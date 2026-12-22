/**
 * Which site a post came from, by the host of its `source` (v10, the Source
 * pie and At a glance). The table is Danbooru's own: the `site` declarations
 * of its source URL parsers (`app/logical/source/url/*.rb`, danbooru
 * `dcf6114`, unchanged at `f7128f8`), each site's domains as Danbooru
 * matches them (`Source::Site.find_by_domain`, the registrable domain).
 *
 * Only what the host alone settles gets a name. A domain several sites
 * share is resolved where a host tells them apart (`HOSTS`), given to the
 * site that owns nearly all of it (pixiv.net and pximg.net to Pixiv,
 * twimg.com to Twitter, dlsite.com to DLsite), or, for a general CDN
 * (cloudfront.net, amazonaws.com, imgix.net, googleapis.com,
 * googleusercontent.com, ggpht.com, ctfassets.net, akamaihd.net,
 * msecnd.net, azurewebsites.net), left out: such a host is "Other". Naver's
 * four sites (Blog, Cafe, Comic, Post) share their domains and are one,
 * "Naver". Danbooru tells some apart by the path; a row keeps the host only.
 */

import type {SourceSiteCount, SourceTally} from '../types';
import {fitsViewerTagLimit} from './search-terms';

/** Hosts whose domain is shared, where the host names the site. */
const HOSTS: ReadonlyMap<string, string> = new Map([
  ['booth.pximg.net', 'Booth'],
  ['fanbox.pixiv.net', 'Fanbox'],
  ['sketch.pixiv.net', 'Pixiv Sketch'],
  ['img-sketch.pixiv.net', 'Pixiv Sketch'],
  ['img-sketch.pximg.net', 'Pixiv Sketch'],
  ['comic.pixiv.net', 'Pixiv Comic'],
  ['img-comic.pximg.net', 'Pixiv Comic'],
  ['public-img-comic.pximg.net', 'Pixiv Comic'],
  ['img-novel.pximg.net', 'Pixiv Comic'],
  ['public-img-novel.pximg.net', 'Pixiv Comic'],
  ['factory.pixiv.net', 'Pixiv Factory'],
  ['ci-en.dlsite.com', 'Ci-En'],
  ['o.twimg.com', 'TwitPic'],
  ['dn3pm25xmtlyu.cloudfront.net', 'TwitPic'],
  ['d3j5vwomefv46c.cloudfront.net', 'TwitPic'],
  ['blogger.googleusercontent.com', 'Blogger'],
]);

/** Each site and its domains (space-separated), as Danbooru declares them. */
const SITES: ReadonlyArray<readonly [string, string]> = [
  ['4chan', '4cdn.org 4chan.org 4channel.org'],
  ['About.me', 'about.me'],
  ['Adobe Portfolio', 'myportfolio.com'],
  ['AllMyLinks', 'allmylinks.com'],
  ['Amazon', 'amzn.asia amzn.to'],
  ['Ameba', 'ameblo.jp ameba.jp'],
  ['AniDB', 'anidb.net'],
  ['Anifty', 'anifty.jp'],
  ['Anime News Network', 'animenewsnetwork.com animenewsnetwork.cc'],
  ['Apple Music', 'apple.com mzstatic.com'],
  ['Arca.live', 'arca.live namu.la'],
  ['Artistree', 'artistree.io'],
  ['ArtStation', 'artstation.com'],
  ['ArtStreet', 'medibang.com'],
  ['Ask.fm', 'ask.fm'],
  ['Baidu', 'baidu.com'],
  ['Baraag', 'baraag.net'],
  ['BCY', 'bcy.net bcyimg.com pstatp.com'],
  ['Behance', 'behance.net'],
  ['Bilibili', 'bilibili.com biliimg.com hdslb.com bili2233.cn b23.tv'],
  ['Bitly', 'bit.ly j.mp'],
  ['Blogger', 'blogger.com blogspot.com'],
  ['Bluesky', 'bsky.app bsky.social bsky.network'],
  ['Boosty', 'boosty.to'],
  ['Booth', 'booth.pm'],
  ['Carrd', 'carrd.co crd.co'],
  ['Ci-En', 'ci-en.jp ci-en.net'],
  ['Cohost', 'cohost.org cohostcdn.org'],
  ['Crepe', 'crepe.cm crepe.land kre.pe'],
  ['Cuttly', 'cutt.ly'],
  ['Danbooru', 'donmai.us donmai.moe'],
  ['DC Inside', 'dcinside.co.kr dcinside.com'],
  [
    'Deviant Art',
    'deviantart.com deviantart.net fav.me sta.sh artworkfolio.com daportfolio.com wixmp.com',
  ],
  ['Diary Pro', 'web-liberty.net'],
  ['Discord', 'discord.gg discord.com discordapp.com discordapp.net'],
  ['DLsite', 'dlsite.com dlsite.net dlsite.jp'],
  ['Dlvr.it', 'dlvr.it'],
  ['Dotpict', 'dotpict.net dotpicko.net'],
  ['Doujinantena', 'doujinantena.com'],
  ['Douyin', 'douyin.com iesdouyin.com douyinpic.com'],
  ['Duitang', 'duitang.com'],
  [
    'E-Hentai',
    'e-hentai.org exhentai.org hath.network ehtracker.org exhentai55ld2wyap5juskbm67czulomrouspdacjamjeloj7ugjbsad.onion',
  ],
  ['E-Shuushuu', 'e-shuushuu.net'],
  ['e621', 'e621.net e926.net'],
  ['Enty', 'enty.jp'],
  ['Facebook', 'facebook.com fb.com fbcdn.net'],
  ['Fanbox', 'fanbox.cc'],
  ['Fandom', 'nocookie.net fandom.com wikia.com'],
  ['Fantia', 'fantia.jp'],
  ['FC2', 'fc2.com fc2web.com fc2blog.net fc2blog.us'],
  ['Flickr', 'flickr.com staticflickr.com'],
  ['Foriio', 'foriio.com fori.io'],
  ['Foundation', 'foundation.app'],
  [
    'Furaffinity',
    'furaffinity.net fxraffinity.net fxfuraffinity.net vxfuraffinity.net xfuraffinity.net',
  ],
  ['Galleria', 'emotionflow.com'],
  ['Gelbooru', 'gelbooru.com'],
  ['Google', 'forms.gle goo.gl'],
  ['Grafolio', 'ogq.me'],
  ['Gumroad', 'gumroad.com gum.co'],
  ['Hentai Foundry', 'hentai-foundry.com'],
  ['Hitomi', 'hitomi.la'],
  ['Hootsuite', 'ow.ly'],
  ['Href.li', 'href.li'],
  ['Huajia', '163.com netease.com'],
  ['Huashijie', 'huashijie.art pandapaint.net'],
  ['ImgBB', 'imgbb.com'],
  ['Imgur', 'imgur.com imgur.io'],
  ['Inkbunny', 'inkbunny.net metapix.net'],
  ['Instagram', 'instagram.com instagr.am cdninstagram.com'],
  ['Is.gd', 'is.gd'],
  ['Itaku', 'itaku.ee'],
  ['Kakao', 'daumcdn.net kakaocdn.net'],
  ['Karabako', 'karabako.net'],
  ['Ko-fi', 'ko-fi.com'],
  ['Konachan', 'konachan.com'],
  ['Linktree', 'linktr.ee'],
  ['Lit.link', 'lit.link'],
  ['Lofter', 'lofter.com 127.net lf127.net 126.net'],
  ['Mailchimp', 'eepurl.com'],
  ['Marshmallow', 'marshmallow-qa.com'],
  ['Mihuashi', 'mihuashi.com'],
  ['Minitokyo', 'minitokyo.net'],
  ['Minus', 'minus.com'],
  ['Mishimmie', 'katawa-shoujo.com'],
  ['Misskey', 'misskey-hub.net'],
  ['Misskey.art', 'misskey.art'],
  ['Misskey.design', 'misskey.design'],
  [
    'Misskey.io',
    'misskey.io misskeyusercontent.com misskeyusercontent.jp arkjp.net',
  ],
  ['Miyoushe', 'mihoyo.com miyoushe.com hoyolab.com hoyo.link'],
  ['Naver', 'naver.com naver.net pstatic.net blog.me naver.me'],
  ['Newgrounds', 'newgrounds.com ngfiles.com ungrounded.net'],
  ['Nico Seiga', 'nicovideo.jp nicoseiga.jp nicomanga.jp nimg.jp nico.ms'],
  ['Nijie', 'nijie.net nijie.info'],
  ['Nijigen Daiaru', 'nijigen-daiaru.com'],
  ['Note', 'note.com note.mu st-note.com'],
  ['Odaibako', 'odaibako.net'],
  ['OpenSea', 'opensea.io openseauserdata.com seadn.io'],
  ['Paheal', 'paheal.net'],
  ['Patreon', 'patreon.com patreonusercontent.com'],
  ['Pawoo', 'pawoo.net'],
  ['Photozou', 'photozou.jp'],
  ['Piapro.jp', 'piapro.jp'],
  ['Picdig', 'picdig.net'],
  ['PicSee', 'pse.is'],
  ['Pinterest', 'pinterest.com pinterest.jp pinimg.com pin.it'],
  ['Pixel Joint', 'pixeljoint.com'],
  ['Pixellent', 'pixellent.me'],
  ['Pixiv', 'pximg.net pixiv.net pixiv.me pixiv.cc p.tl phixiv.net'],
  ['Plurk', 'plurk.com'],
  ['Poipiku', 'poipiku.com'],
  ['Postype', 'postype.com posty.pe'],
  ['Privatter', 'privatter.net'],
  ['Reddit', 'reddit.com redd.it redditmedia.com'],
  ['Redgifs', 'redgifs.com'],
  ['Reurl', 'reurl.cc'],
  ['Rule34.us', 'rule34.us'],
  ['Rule34.xxx', 'rule34.xxx'],
  ['Safebooru', 'safebooru.org'],
  ['Sankaku Complex', 'sankakucomplex.com'],
  ['ShortURL.at', 'shorturl.at'],
  ['Skeb', 'skeb.jp'],
  ['Sketchfab', 'skfb.ly'],
  ['Skima', 'skima.jp wskima.com'],
  ['Skland', 'skland.com hycdn.cn'],
  ['SpinSpin', 'spin-spin.com spinspin.net'],
  ['T.ly', 't.ly'],
  ['Taittsuu', 'taittsuu.com'],
  ['TBIB', 'tbib.org'],
  ['TikTok', 'tiktok.com tiktokcdn-us.com tiktokcdn-eu.com'],
  ['Tinami', 'tinami.com tinami.jp'],
  ['Tiny.cc', 'tiny.cc'],
  ['TinyURL', 'tinyurl.com'],
  ['Tistory', 'tistory.com'],
  ['Toranoana', 'toranoana.jp'],
  ['Toyhouse', 'toyhou.se'],
  ['Tumblr', 'tumblr.com tmblr.co'],
  ['Twipple', 'twpl.jp twipple.jp twpf.jp'],
  ['TwitPic', 'twitpic.com'],
  [
    'Twitter',
    'twitter.com twimg.com x.com t.co fxtwitter.com vxtwitter.com twittpr.com fixvx.com fixupx.com nitter.net xcancel.com poast.org privacydev.net',
  ],
  ['Unsafelink', 'unsafelink.com'],
  [
    'Vk',
    'vk.com vk.cc vk.me vk.ru vk.team vk.company vkontakte.ru mvk.com userapi.com',
  ],
  ['Weibo', 'weibo.com weibo.cn sinaimg.cn weibocdn.com t.cn'],
  ['WordPress', 'wp.me'],
  ['X.gd', 'x.gd'],
  ['Xfolio', 'xfolio.jp'],
  [
    'Xiaohongshu',
    'xiaohongshu.com rednote.com xhscdn.com rednotecdn.com xhslink.com xhslink.cn',
  ],
  ["Yachiyo's Room", 'yachiyo-room.com'],
  ['Yande.re', 'yande.re'],
  ['Yfrog', 'yfrog.com'],
  ['YouTube', 'youtube.com youtu.be ytimg.com'],
  ['Zerochan', 'zerochan.net'],
];

const DOMAINS: ReadonlyMap<string, string> = new Map(
  SITES.flatMap(([site, domains]) =>
    domains.split(' ').map(domain => [domain, site] as const),
  ),
);

/** A row's `src` for a post without a source. */
const NO_SOURCE_HOST = '';
/** A row's `src` for a source that is not an http(s) URL. */
const NOT_A_URL_HOST = '?';
/** What a row without a stored source is counted as: not a known site. */
export const UNKNOWN_SOURCE = NOT_A_URL_HOST;

/**
 * What a row keeps of a post's `source` (`PostRecord.src`): the URL's host
 * in lower case without a leading `www.`; `''` when there is none, `'?'`
 * when it is not an http(s) URL (a note such as "self-made", a file name).
 */
export function sourceHostOf(source: string | undefined): string {
  const text = (source ?? '').trim();
  if (!text) return NO_SOURCE_HOST;
  if (!/^https?:\/\//i.test(text)) return NOT_A_URL_HOST;
  let host: string;
  try {
    host = new URL(text).hostname.toLowerCase();
  } catch {
    return NOT_A_URL_HOST;
  }
  if (!host) return NOT_A_URL_HOST;
  return host.replace(/^www\./, '').replace(/\.$/, '');
}

/**
 * The site a stored host belongs to, or null when it cannot be told
 * ("Other": an unknown site, a shared CDN, a source that is not a URL).
 * `''` (no source) is null too; the caller counts it apart.
 */
export function siteOfHost(host: string): string | null {
  if (!host || host === NOT_A_URL_HOST) return null;
  const exact = HOSTS.get(host);
  if (exact) return exact;
  const labels = host.split('.');
  // The longest suffix first: `dcinside.co.kr` before `co.kr`.
  for (let i = 0; i < labels.length - 1; i++) {
    const site = DOMAINS.get(labels.slice(i).join('.'));
    if (site) return site;
  }
  // Blogger's country domains (`blogspot.jp`, `blogspot.co.uk`): Danbooru
  // matches its second-level name (`url.sld == "blogspot"`).
  if (labels.includes('blogspot')) return 'Blogger';
  return null;
}

/**
 * `hosts` with `count` more posts whose source is not known: counted as a
 * source that is not a site's (Others), not as posts without a source.
 */
export function withUnknownSources(
  hosts: ReadonlyMap<string, number>,
  count: number,
): Map<string, number> {
  const out = new Map(hosts);
  out.set(NOT_A_URL_HOST, (out.get(NOT_A_URL_HOST) ?? 0) + count);
  return out;
}

/** Whether a stored host stands for "no source". */
export function isNoSourceHost(host: string): boolean {
  return host === NO_SOURCE_HOST;
}

/**
 * A domain to search a site's posts by (`source:*<domain>*`): the
 * registrable part of the host, as the table knows it, else the host. A
 * host that names its site on a domain another site owns (`HOSTS`:
 * `booth.pximg.net` is Booth's, `pximg.net` Pixiv's) is searched whole,
 * or the search would list the other site's posts.
 */
export function searchDomainOfHost(host: string): string {
  if (HOSTS.has(host)) return host;
  const labels = host.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const domain = labels.slice(i).join('.');
    if (DOMAINS.has(domain)) return domain;
  }
  return host;
}

/** Sorts posts per stored host ({@link sourceHostOf}) into sites. */
export function tallySources(hosts: ReadonlyMap<string, number>): SourceTally {
  const bySite = new Map<
    string,
    {count: number; domains: Map<string, number>}
  >();
  let other = 0;
  let none = 0;
  let total = 0;
  for (const [host, n] of hosts) {
    total += n;
    if (isNoSourceHost(host)) {
      none += n;
      continue;
    }
    const site = siteOfHost(host);
    if (!site) {
      other += n;
      continue;
    }
    const entry = bySite.get(site) ?? {count: 0, domains: new Map()};
    entry.count += n;
    const domain = searchDomainOfHost(host);
    entry.domains.set(domain, (entry.domains.get(domain) ?? 0) + n);
    bySite.set(site, entry);
  }
  const sites: SourceSiteCount[] = [...bySite].map(
    ([site, {count, domains}]) => {
      const byPosts = [...domains]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([domain]) => domain);
      return {site, count, domain: byPosts[0], domains: byPosts};
    },
  );
  sites.sort((a, b) => b.count - a.count || a.site.localeCompare(b.site));
  return {sites, other, none, total};
}

/**
 * The wildcard a `source:` search finds a domain's posts by. Danbooru
 * matches it anywhere in the URL, so a name of one letter before its first
 * dot (x.com, and the link shorteners t.co, t.cn, t.ly, j.mp, p.tl, x.gd)
 * is searched between slashes: `*t.co*` would also find deviantart.com and
 * reddit.com, `*x.com*` wix.com and dropbox.com. Such a search leaves out
 * the few sources written with a subdomain (`www.x.com`, `mobile.x.com`),
 * which the slice still counts. Longer names keep the open form, which
 * also finds their subdomains (`i.pximg.net`, `m.vk.com`).
 */
function sourcePattern(domain: string): string {
  const anchored = domain.indexOf('.') === 1;
  return anchored ? `*/${domain}/*` : `*${domain}*`;
}

/**
 * The domains a site's search ({@link siteSearchTerms}) names, in its
 * order.
 */
export function domainsOfSiteSearch(terms: string): string[] {
  return [...terms.matchAll(/(?:^|\s)~?source:\*\/?([^*\s/]+)\/?\*/g)].map(
    m => m[1],
  );
}

/**
 * The search for a site's posts, after `user:<name>`: its domains OR'ed
 * (`~source:*x.com* ~source:*twitter.com*`), most posts first, as many as
 * the viewer's tag limit takes with the `user:` term — all from Gold, two
 * for a Member — so the search finds what the slice counts. Where only one
 * fits (a logged-out viewer), the domain most posts are on, alone: the
 * other domains' posts are counted but not in that search.
 */
export function siteSearchTerms(site: SourceSiteCount): string {
  const terms = (n: number) =>
    n === 1
      ? `source:${sourcePattern(site.domain)}`
      : site.domains
          .slice(0, n)
          .map(domain => `~source:${sourcePattern(domain)}`)
          .join(' ');
  for (let n = site.domains.length; n > 1; n--) {
    if (fitsViewerTagLimit(`user:x ${terms(n)}`)) return terms(n);
  }
  return terms(1);
}
