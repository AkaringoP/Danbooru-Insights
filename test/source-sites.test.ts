import {describe, expect, it} from 'vitest';
import {
  isNoSourceHost,
  searchDomainOfHost,
  siteOfHost,
  sourceHostOf,
  tallySources,
} from '../src/core/source-sites';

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
      {site: 'Pixiv', count: 8, domain: 'pximg.net'},
      {site: 'Twitter', count: 8, domain: 'twimg.com'},
    ]);
    expect(t.other).toBe(3);
    expect(t.none).toBe(6);
    expect(t.total).toBe(25);
  });
});
