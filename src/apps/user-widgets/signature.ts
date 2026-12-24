/**
 * Signature Characters: the characters, copyrights and artists whose posts
 * on Danbooru are in large part this account's uploads.
 */
import {isAnonymousViewer} from '../../core/search-terms';
import type {SignatureTag} from '../../core/signature-tags';
import {attachTagRankCards} from '../../ui/tag-rank-card';
import {getLevelClass} from '../../utils';
import type {UserWidgetContext, UserWidgetDef} from './shared/context';
import signatureDark from './shared/previews/signature-dark.webp?inline';
import signatureLight from './shared/previews/signature-light.webp?inline';
import {
  renderSignature,
  type SignatureState,
  type SignatureViewOptions,
} from './signature-render';

/** The name the rank cards are asked and kept under, as At a glance's. */
const rankName = (ctx: UserWidgetContext) => ctx.user.name.replace(/ /g, '_');

/** The user's place among the uploaders of `tag`, from the tag's rank card. */
async function rankOf(
  ctx: UserWidgetContext,
  tag: SignatureTag,
): Promise<number | null> {
  if (isAnonymousViewer()) return null;
  const card = await ctx.dataManager.getTagRankCard(
    rankName(ctx),
    tag.name,
    tag.uploads,
  );
  if (card.ranking.state !== 'ok') return null;
  for (const line of card.ranking.lines) {
    if (line.kind === 'row' && line.row.isUser) return line.row.rank;
  }
  return null;
}

export const signatureWidget: UserWidgetDef = {
  id: 'signature',
  title: 'Signature Characters',
  icon: '✍️',
  description:
    "The characters, copyrights and artists whose posts on Danbooru are in large part this user's uploads: the share of each, and a map of every tag with 20 or more uploads.",
  preview: {light: signatureLight, dark: signatureDark},
  width: 'full',
  needs: [],
  mount(host, ctx) {
    host.classList.add('di-widget-spaced');
    const uploads = new Map<string, number>();
    const options: SignatureViewOptions = {
      userName: ctx.user.normalizedName,
      userLabel: ctx.user.name,
      userHref: `/users/${ctx.user.id}`,
      levelClass: getLevelClass(ctx.user.level_string),
      signal: ctx.signal,
      listen: (target, type, handler) => ctx.listen(target, type, handler),
      loadPicture: ids => ctx.dataManager.getSignaturePicture(ids),
      loadRank: tag => rankOf(ctx, tag),
    };
    const show = (state: SignatureState) => {
      if (!ctx.signal.aborted) renderSignature(host, state, options);
    };
    // The post counts are asked after the dashboard is drawn: a dozen
    // requests the other widgets do not wait for.
    const load = () => {
      show({kind: 'loading'});
      void ctx.dataManager
        .getSignatureTags(ctx.user)
        .then(data => {
          if (!data) {
            show({kind: 'unavailable', updating: watching});
            return;
          }
          uploads.clear();
          for (const kind of Object.values(data.kinds)) {
            for (const t of [
              ...kind.signature,
              ...kind.nearlyAll,
              ...kind.others,
            ]) {
              uploads.set(t.name, t.uploads);
            }
          }
          show({kind: 'data', data});
        })
        .catch(() => show({kind: 'failed', retry: load}));
    };
    // Rows the update of the stored posts has yet to reach are counted
    // once it has ended.
    let watching = !!ctx.backfill;
    ctx.backfill?.watch(
      () => {},
      () => {
        watching = false;
        load();
      },
      ctx.signal,
      () => {
        watching = false;
        load();
      },
    );
    attachTagRankCards(host, {
      load: tag =>
        ctx.dataManager.getTagRankCard(
          rankName(ctx),
          tag,
          uploads.get(tag) ?? null,
        ),
      signal: ctx.signal,
    });
    load();
  },
};
