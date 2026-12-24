/**
 * Uploader Type (a trial): one copyright or many, few rare characters or
 * many, and where that puts the account among other uploaders; its original
 * works apart, by their artists.
 */
import {getLevelClass} from '../../utils';
import {UPLOADER_TYPE_MIN_UPLOADS} from '../widget-gates';
import type {UserWidgetDef} from './shared/context';
import typeDark from './shared/previews/uploaderType-dark.webp?inline';
import typeLight from './shared/previews/uploaderType-light.webp?inline';
import {
  renderUploaderType,
  type UploaderTypeState,
} from './uploader-type-render';

export const uploaderTypeWidget: UserWidgetDef = {
  id: 'uploaderType',
  title: 'Uploader Type',
  icon: '🧭',
  description:
    'A trial. How this user uploads: one copyright or many, few rare characters or many, as one of four types among uploaders of the last year. Original works apart, by their artists.',
  preview: {light: typeLight, dark: typeDark},
  width: 'full',
  lock: {
    minUploads: UPLOADER_TYPE_MIN_UPLOADS,
    message:
      'Uploader Type unlocks at 200 uploads: fewer say little about a habit.',
  },
  needs: [],
  mount(host, ctx) {
    host.classList.add('di-widget-spaced');
    const show = (state: UploaderTypeState) => {
      if (ctx.signal.aborted) return;
      renderUploaderType(host, state, {
        userName: ctx.user.normalizedName,
        userLabel: ctx.user.name,
        userHref: `/users/${ctx.user.id}`,
        levelClass: getLevelClass(ctx.user.level_string),
        listen: (target, type, handler) => ctx.listen(target, type, handler),
      });
    };
    let watching = !!ctx.backfill;
    const load = () => {
      show({kind: 'loading'});
      void ctx.dataManager
        .getUploaderType(ctx.user)
        .then(data =>
          show(
            data ? {kind: 'data', data} : {kind: 'none', updating: watching},
          ),
        )
        .catch(() => show({kind: 'failed', retry: load}));
    };
    const again = () => {
      watching = false;
      load();
    };
    ctx.backfill?.watch(() => {}, again, ctx.signal, again);
    load();
  },
};
