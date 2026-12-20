/**
 * Tag Cloud: the tags the account uploads more than the site does.
 */
import {renderTagCloudWidget} from '../../ui/tag-cloud-widget';
import {TAG_CLOUD_MIN_UPLOADS} from '../widget-gates';
import type {UserWidgetDef} from './shared/context';

export const tagCloudWidget: UserWidgetDef = {
  id: 'tagCloud',
  title: 'Tag Cloud',
  icon: '🏷️',
  width: 'full',
  lock: {
    minUploads: TAG_CLOUD_MIN_UPLOADS,
    message:
      'Tag cloud unlocks at 100 uploads to ensure the analysis has enough data to be useful.',
  },
  needs: ['tagCloud'],
  mount(host, ctx) {
    host.classList.add('di-widget-spaced');
    renderTagCloudWidget(host, {
      initialData: ctx.resource('tagCloud').data,
      fetchData: (catId: number) =>
        ctx.dataManager.getTagCloudData(ctx.user, catId),
      userName: ctx.user.normalizedName,
      categories: [
        {id: 0, label: 'General', color: '#0075f8'},
        {id: 1, label: 'Artist', color: '#a00'},
        {id: 3, label: 'Copy', color: '#a800aa'},
        {id: 4, label: 'Char', color: '#00ab2c'},
      ],
    });
  },
};
