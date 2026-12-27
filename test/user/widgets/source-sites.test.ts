// @vitest-environment jsdom
import {afterEach, describe, expect, it} from 'vitest';
import {
  domainsOfSiteSearch,
  isNoSourceHost,
  searchDomainOfHost,
  siteOfHost,
  siteSearchTerms,
  sourceHostOf,
  tallySources,
} from '../../../src/core/source-sites';

describe('sourceHostOf', () => {
  it('keeps the host in lower case without www', () => {
    expect(sourceHostOf('https://www.pixiv.net/artworks/123')).toBe(
      'pixiv.net',
    );
    expect(sourceHostOf('https://I.PXIMG.NET/img-original/a.png')).toBe(
      'i.pximg.net',
    );
    expect(sourceHostOf('http://x.com/user/status/1')).toBe('x.com');
  });

  it("gives '' for no source and '?' for one that is not a URL", () => {
    expect(sourceHostOf(undefined)).toBe('');
    expect(sourceHostOf('   ')).toBe('');
    expect(sourceHostOf('self-made')).toBe('?');
    expect(sourceHostOf('file://C:/a.png')).toBe('?');
    expect(sourceHostOf('https://')).toBe('?');
    expect(isNoSourceHost('')).toBe(true);
    expect(isNoSourceHost('?')).toBe(false);
  });
});

describe('siteOfHost', () => {
  it('names a site by any of its domains', () => {
    expect(siteOfHost('pixiv.net')).toBe('Pixiv');
    expect(siteOfHost('i.pximg.net')).toBe('Pixiv');
    expect(siteOfHost('x.com')).toBe('Twitter');
    expect(siteOfHost('pbs.twimg.com')).toBe('Twitter');
    expect(siteOfHost('fxtwitter.com')).toBe('Twitter');
    expect(siteOfHost('bsky.app')).toBe('Bluesky');
    expect(siteOfHost('cdn.bsky.app')).toBe('Bluesky');
    expect(siteOfHost('misskeyusercontent.com')).toBe('Misskey.io');
    expect(siteOfHost('gall.dcinside.co.kr')).toBe('DC Inside');
    expect(siteOfHost('cafe.naver.com')).toBe('Naver');
    expect(siteOfHost('postfiles.pstatic.net')).toBe('Naver');
  });

  it('tells apart the hosts of a shared domain', () => {
    expect(siteOfHost('booth.pximg.net')).toBe('Booth');
    expect(siteOfHost('fanbox.cc')).toBe('Fanbox');
    expect(siteOfHost('downloads.fanbox.cc')).toBe('Fanbox');
    expect(siteOfHost('img-sketch.pximg.net')).toBe('Pixiv Sketch');
    expect(siteOfHost('ci-en.dlsite.com')).toBe('Ci-En');
    expect(siteOfHost('img.dlsite.jp')).toBe('DLsite');
    expect(siteOfHost('dlsite.com')).toBe('DLsite');
  });

  it('leaves general CDNs, unknown sites and non-URLs as Other', () => {
    expect(siteOfHost('d1abc.cloudfront.net')).toBeNull();
    expect(siteOfHost('s3.amazonaws.com')).toBeNull();
    expect(siteOfHost('lh3.googleusercontent.com')).toBeNull();
    expect(siteOfHost('example.com')).toBeNull();
    expect(siteOfHost('?')).toBeNull();
    expect(siteOfHost('')).toBeNull();
  });

  it("reads Blogger's country domains", () => {
    expect(siteOfHost('someone.blogspot.jp')).toBe('Blogger');
    expect(siteOfHost('someone.blogspot.com')).toBe('Blogger');
  });
});

describe('searchDomainOfHost', () => {
  it("is the host's domain the table knows, else the host", () => {
    expect(searchDomainOfHost('i.pximg.net')).toBe('pximg.net');
    expect(searchDomainOfHost('gall.dcinside.co.kr')).toBe('dcinside.co.kr');
    expect(searchDomainOfHost('a.example.com')).toBe('a.example.com');
  });

  it("keeps a host that names its site on another site's domain", () => {
    // Booth's pictures are on Pixiv's CDN: `*pximg.net*` would list the
    // account's Pixiv posts under the Booth slice.
    for (const host of [
      'booth.pximg.net',
      'fanbox.pixiv.net',
      'sketch.pixiv.net',
      'img-sketch.pximg.net',
    ]) {
      expect(searchDomainOfHost(host)).toBe(host);
      expect(siteOfHost(host)).not.toBe(siteOfHost('i.pximg.net'));
    }
  });
});

describe('tallySources', () => {
  it('sorts hosts into sites, other and no source', () => {
    const t = tallySources(
      new Map([
        ['i.pximg.net', 5],
        ['pixiv.net', 3],
        ['x.com', 4],
        ['pbs.twimg.com', 4],
        ['example.com', 2],
        ['?', 1],
        ['', 6],
      ]),
    );
    expect(t.sites).toEqual([
      {
        site: 'Pixiv',
        count: 8,
        domain: 'pximg.net',
        domains: ['pximg.net', 'pixiv.net'],
      },
      {
        site: 'Twitter',
        count: 8,
        domain: 'twimg.com',
        domains: ['twimg.com', 'x.com'],
      },
    ]);
    expect(t.other).toBe(3);
    expect(t.none).toBe(6);
    expect(t.total).toBe(25);
  });
});

describe('siteSearchTerms', () => {
  const twitter = {
    site: 'Twitter',
    count: 10,
    domain: 'x.com',
    domains: ['x.com', 'twitter.com', 'twimg.com'],
  };
  const atLevel = (level: string | null) => {
    if (level === null) delete document.body.dataset.currentUserLevel;
    else document.body.dataset.currentUserLevel = level;
  };
  afterEach(() => atLevel(null));

  it('ORs every domain from Gold', () => {
    atLevel('30');
    expect(siteSearchTerms(twitter)).toBe(
      '~source:*/x.com/* ~source:*twitter.com* ~source:*twimg.com*',
    );
  });

  it('ORs the two with the most posts for a Member (user: and two terms)', () => {
    atLevel('20');
    expect(siteSearchTerms(twitter)).toBe(
      '~source:*/x.com/* ~source:*twitter.com*',
    );
  });

  it('keeps the domain with the most posts alone for a logged-out viewer', () => {
    atLevel('0');
    expect(siteSearchTerms(twitter)).toBe('source:*/x.com/*');
  });

  it('searches a very short domain between slashes, and reads it back', () => {
    atLevel('30');
    // `*t.co*` would also find deviantart.com and reddit.com.
    const terms = siteSearchTerms({
      ...twitter,
      domains: ['t.co', 'twitter.com', 'x.com'],
    });
    expect(terms).toBe(
      '~source:*/t.co/* ~source:*twitter.com* ~source:*/x.com/*',
    );
    expect(domainsOfSiteSearch(terms)).toEqual([
      't.co',
      'twitter.com',
      'x.com',
    ]);
    expect(domainsOfSiteSearch('source:*pixiv.net*')).toEqual(['pixiv.net']);
    expect(domainsOfSiteSearch('source:none')).toEqual([]);
    // Two letters keep the open form: `m.vk.com` must still be found.
    expect(
      siteSearchTerms({
        site: 'Vk',
        count: 1,
        domain: 'vk.com',
        domains: ['vk.com'],
      }),
    ).toBe('source:*vk.com*');
  });

  it('keeps a site of one domain plain', () => {
    atLevel('30');
    expect(
      siteSearchTerms({...twitter, domain: 'x.com', domains: ['x.com']}),
    ).toBe('source:*/x.com/*');
  });
});
