/**
 * Tag Cloud: the tags the account uploads more than the site does.
 */
import {renderTagCloudWidget} from '../../ui/tag-cloud-widget';
import {TAG_CLOUD_MIN_UPLOADS} from '../widget-gates';
import type {UserWidgetDef} from './shared/context';
import tagCloudDark from './shared/previews/tagCloud-dark.webp?inline';
import tagCloudLight from './shared/previews/tagCloud-light.webp?inline';

/** A category's name in its cache key (`getTagCloudData`). */
const CATEGORY_KEYS: Record<number, string> = {
  0: 'general',
  1: 'artist',
  3: 'copyright',
  4: 'character',
};

export const tagCloudWidget: UserWidgetDef = {
  id: 'tagCloud',
  title: 'Tag Cloud',
  description:
    'The tags this user uploads more often than Danbooru as a whole does, larger the more they stand out, by category: general, artist, copyright, character.',
  preview: {light: tagCloudLight, dark: tagCloudDark},
  width: 'full',
  lock: {
    minUploads: TAG_CLOUD_MIN_UPLOADS,
    message:
      'Tag cloud unlocks at 100 uploads to ensure the analysis has enough data to be useful.',
  },
  needs: ['tagCloud'],
  mount(host, ctx) {
    host.classList.add('di-widget-spaced');
    const failed = (category: string) =>
      ctx.dataManager.loadFailed(`tag_cloud_${category}`);
    renderTagCloudWidget(host, {
      initialData: failed('general') ? null : ctx.resource('tagCloud').data,
      fetchData: async (catId: number) => {
        const items = await ctx.dataManager.getTagCloudData(ctx.user, catId);
        if (items.length === 0 && failed(CATEGORY_KEYS[catId] ?? '')) {
          throw new Error('Tag cloud request failed');
        }
        return items;
      },
      userName: ctx.user.normalizedName,
      categories: [
        // Each a variable: the dark dashboard sets Danbooru's dark steps.
        {id: 0, label: 'General', color: 'var(--di-cat-general, #0075f8)'},
        {id: 1, label: 'Artist', color: 'var(--di-cat-artist, #a00)'},
        {id: 3, label: 'Copyright', color: 'var(--di-cat-copyright, #a800aa)'},
        {id: 4, label: 'Character', color: 'var(--di-cat-character, #00ab2c)'},
      ],
    });
  },
};
