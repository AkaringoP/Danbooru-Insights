/**
 * Uploader Type (a trial): one copyright or many, few rare characters or
 * many, and where that puts the account among other uploaders; its original
 * works apart, by their artists.
 */
import {chartRequestUrl, viewerUserId} from '../../core/chart-request';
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
    // Only the account itself can ask not to be drawn elsewhere.
    const ask = viewerUserId() === own ? chartRequestUrl() : undefined;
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
        names,
        levelClass: getLevelClass(ctx.user.level_string),
        ask,
        signal: ctx.signal,
      });
    };
    let watching = !!ctx.backfill;
    // Those drawn and those listed as similar, in one request: the ones not
    // named yet (a plane that came with the end of the stored posts' update
    // lists uploaders the first request did not know of).
    const loadNames = (data: UploaderType) => {
      const ids = [
        ...new Set(
          [
            ...dots.works,
            ...dots.original,
            ...data.planes.flatMap(plane => similarUploaders(plane, own)),
          ].map(dot => dot.id),
        ),
      ].filter(id => !names.has(id));
      if (ids.length === 0) return;
      ctx.dataManager
        .getUserNames(ids)
        .then(all => {
          all.forEach((name, id) => names.set(id, name));
          if (!ctx.signal.aborted) nameUploaders(host, names);
        })
        .catch(e => log.warn('Uploader names failed to load', {error: e}));
    };
    let runs = 0;
    let drawn = false;
    const load = () => {
      const run = ++runs;
      // What is being read stays while it is counted again (the end of the
      // stored posts' update), and when that fails.
      if (!drawn) show({kind: 'loading'});
      void ctx.dataManager
        .getUploaderType(ctx.user)
        .then(data => {
          // A later load has started (its answer is the one to show), or
          // the widget is gone.
          if (run !== runs || ctx.signal.aborted) return;
          const placed = !!data && data.planes.length > 0;
          drawn = placed;
          if (!data) show({kind: 'none', updating: watching});
          else if (placed) show({kind: 'data', data});
          // Original works enough for a plane, their artists not stored
          // yet: not an account with too few uploads.
          else if (data.unread) show({kind: 'unread', updating: watching});
          else show({kind: 'few'});
          if (data && placed) loadNames(data);
        })
        .catch((e: unknown) => {
          log.warn('Uploader type failed to load', {error: e});
          if (run === runs && !drawn) show({kind: 'failed', retry: load});
        });
    };
    const again = () => {
      watching = false;
      load();
    };
    ctx.backfill?.watch(() => {}, again, ctx.signal, again);
    // An update that had already ended has loaded it just above.
    if (runs === 0) load();
  },
};
