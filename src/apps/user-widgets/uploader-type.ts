/**
 * Uploader Type (a trial): one copyright or many, few rare characters or
 * many, and where that puts the account among other uploaders; its original
 * works apart, by their artists.
 */
import {createLogger} from '../../core/logger';
import {
  countLevels,
  drawDots,
  similarUploaders,
  type UploaderType,
} from '../../core/uploader-type';
import {getLevelClass} from '../../utils';
import {UPLOADER_TYPE_MIN_UPLOADS} from '../widget-gates';
import type {UserWidgetDef} from './shared/context';
import typeDark from './shared/previews/uploaderType-dark.webp?inline';
import typeLight from './shared/previews/uploaderType-light.webp?inline';
import {
  nameUploaders,
  renderUploaderType,
  type UploaderTypeState,
} from './uploader-type-render';

const log = createLogger('UploaderType');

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
    // Drawn anew at each open, and kept while the widget is there.
    const own = Number(ctx.user.id);
    const dots = {
      works: drawDots('works', own),
      original: drawDots('original', own),
    };
    const levels = {
      works: countLevels('works', own),
      original: countLevels('original', own),
    };
    // Filled once they are in; a dot without one still opens its profile.
    const names = new Map<number, string>();
    const show = (state: UploaderTypeState) => {
      if (ctx.signal.aborted) return;
      renderUploaderType(host, state, {
        dots,
        levels,
        userName: ctx.user.normalizedName,
        userId: own,
        userLabel: ctx.user.name,
        userHref: `/users/${ctx.user.id}`,
        names,
        levelClass: getLevelClass(ctx.user.level_string),
        signal: ctx.signal,
      });
    };
    let watching = !!ctx.backfill;
    // Those drawn and those listed as similar, in one request.
    const loadNames = (data: UploaderType) =>
      ctx.dataManager
        .getUserNames([
          ...new Set(
            [
              ...dots.works,
              ...dots.original,
              ...data.planes.flatMap(plane => similarUploaders(plane, own)),
            ].map(dot => dot.id),
          ),
        ])
        .then(all => {
          all.forEach((name, id) => names.set(id, name));
          if (!ctx.signal.aborted) nameUploaders(host, names);
        })
        .catch(e => log.warn('Uploader names failed to load', {error: e}));
    const load = () => {
      show({kind: 'loading'});
      void ctx.dataManager
        .getUploaderType(ctx.user)
        .then(data => {
          show(
            data ? {kind: 'data', data} : {kind: 'none', updating: watching},
          );
          if (data && !names.size) void loadNames(data);
        })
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
