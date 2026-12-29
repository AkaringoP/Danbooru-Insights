/**
 * A dashboard open's data as named resources.
 *
 * A resource is made the first time something asks for it, and every later
 * ask in the same open gets the same promise. A widget names the resources it
 * reads; the dashboard asks for the union of what its widgets name, so a
 * widget that is not drawn costs nothing. A resource can ask for others while
 * it loads ({@link ResourceLoadContext.need}).
 *
 * Every load is traced: who asked for it, when it started, how long it took
 * and how it ended. The trace is what the logs show: a debug line per
 * resource as it starts and ends, a warning naming the resource, the widgets
 * that asked for it and what was still loading when one fails, and a summary
 * when a whole load ends. The spinner follows the same trace: one step per
 * resource, its detail line the resource at work.
 *
 * Nothing here knows about a particular dashboard: the user dashboard's
 * resources are in `user-analytics-data.ts`.
 */
import {createLogger} from '../core/logger';
import {perfLogger} from '../core/perf-logger';
import type {ReportProgress} from './progress-tracker';

const log = createLogger('Dashboard');

/** What a resource's `load` is given. */
interface ResourceLoadContext<V> {
  /** Another resource of the same open; it is traced as asked for by this one. */
  need<K extends keyof V & string>(key: K): Promise<V[K]>;
  /** A detail line for the spinner while this resource works. */
  sub(message: string): void;
}

interface ResourceDef<V, K extends keyof V> {
  /** What it is, in a few words: the spinner and the logs name it so. */
  readonly label: string;
  load(rc: ResourceLoadContext<V>): Promise<V[K]>;
}

export type ResourceDefs<V> = {readonly [K in keyof V]: ResourceDef<V, K>};

/** One resource's load, as far as it has gone. */
interface ResourceTrace {
  readonly key: string;
  readonly label: string;
  /** Widget ids or `resource:<key>`, the first asker first. */
  readonly requestedBy: string[];
  state: 'loading' | 'done' | 'failed';
  /** Milliseconds after the store was made. */
  readonly startedAt: number;
  ms?: number;
  /** The failure's message; for a dependency, which resource failed. */
  error?: string;
}

/** A resource failed because one it needed did. */
class ResourceDependencyError extends Error {
  constructor(
    readonly resource: string,
    readonly dependency: string,
  ) {
    super(`${resource} needs ${dependency}, which failed`);
    this.name = 'ResourceDependencyError';
  }
}

/** Some of the resources a {@link ResourceStore.load} asked for failed. */
export class ResourceLoadError extends Error {
  constructor(readonly failed: string[]) {
    super(`Dashboard resources failed: ${failed.join(', ')}`);
    this.name = 'ResourceLoadError';
  }
}

export interface ResourceStore<V> {
  /** The resource, made on the first ask. */
  get<K extends keyof V & string>(key: K, requestedBy: string): Promise<V[K]>;
  /**
   * A resource that has loaded. Throws for one never asked for or not yet
   * loaded: a widget reads only what it named, and the dashboard loads that
   * before it mounts the widget.
   */
  value<K extends keyof V & string>(key: K): V[K];
  /** The resource if it has loaded, else undefined. */
  peek<K extends keyof V & string>(key: K): V[K] | undefined;
  /**
   * Asks for every resource each requester names and waits for all of them.
   * Rejects with a {@link ResourceLoadError} when any failed, after every
   * one has ended (each failure is logged where it happens).
   */
  load(
    requests: ReadonlyArray<[string, readonly (keyof V & string)[]]>,
  ): Promise<void>;
  /** Every resource asked for so far, in the order they were asked. */
  trace(): ResourceTrace[];
}

/** The resources still at work, the first few by name. */
function waitingLine(labels: string[]): string {
  if (!labels.length) return '';
  const shown = labels.slice(0, WAITING_NAMES).join(', ');
  const more = labels.length - WAITING_NAMES;
  return `Waiting for ${shown}${more > 0 ? ` and ${more} more` : ''}`;
}

/** How many resources the spinner's waiting line names. */
const WAITING_NAMES = 3;

interface Entry {
  promise: Promise<unknown>;
  trace: ResourceTrace;
  settled: boolean;
  value?: unknown;
}

/**
 * Makes the resource store of one dashboard open. `report` drives the
 * spinner while a {@link ResourceStore.load} runs: `<label> · done / asked`,
 * the detail line the last message a resource sent, or the resources still
 * at work when it has nothing to say.
 */
export function createResourceStore<V>(
  defs: ResourceDefs<V>,
  options: {label: string; report?: ReportProgress; name?: string} = {
    label: 'Loading',
  },
): ResourceStore<V> {
  const name = options.name ?? 'dashboard';
  const report = options.report ?? (() => {});
  const t0 = performance.now();
  const entries = new Map<string, Entry>();
  const now = () => Math.round(performance.now() - t0);
  let reporting = false;

  const counts = () => {
    let done = 0;
    for (const e of entries.values()) if (e.settled) done++;
    return {done, total: entries.size};
  };
  const headline = () => {
    const {done, total} = counts();
    // Before the first resource is asked for there is nothing to count.
    return total ? `${options.label} · ${done} / ${total}` : options.label;
  };
  const loadingLabels = () =>
    [...entries.values()].filter(e => !e.settled).map(e => e.trace.label);
  const emit = (detail?: string) => {
    if (!reporting) return;
    report({label: headline(), detail: detail ?? waitingLine(loadingLabels())});
  };

  function start<K extends keyof V & string>(
    key: K,
    requestedBy: string,
  ): Entry {
    const def = defs[key];
    const trace: ResourceTrace = {
      key,
      label: def.label,
      requestedBy: [requestedBy],
      state: 'loading',
      startedAt: now(),
    };
    const entry: Entry = {promise: Promise.resolve(), trace, settled: false};
    entries.set(key, entry);
    log.debug(`Resource ${key}: start`, {requestedBy});
    emit(`${def.label}…`);

    const rc: ResourceLoadContext<V> = {
      need: dep =>
        get(dep, `resource:${key}`).catch(() => {
          throw new ResourceDependencyError(key, dep);
        }),
      sub: message => emit(`${def.label}: ${message}`),
    };
    const begun = performance.now();
    entry.promise = Promise.resolve()
      .then(() => def.load(rc))
      .then(
        value => {
          trace.ms = Math.round(performance.now() - begun);
          trace.state = 'done';
          entry.value = value;
          entry.settled = true;
          log.debug(`Resource ${key}: done`, {ms: trace.ms});
          perfLogger.event(`dbi:res:${key}`, trace.ms, {
            requestedBy: trace.requestedBy.join(','),
          });
          emit();
          return value;
        },
        (e: unknown) => {
          trace.ms = Math.round(performance.now() - begun);
          trace.state = 'failed';
          trace.error = e instanceof Error ? e.message : String(e);
          entry.settled = true;
          if (e instanceof ResourceDependencyError) {
            log.debug(`Resource ${key}: skipped`, {
              ms: trace.ms,
              because: e.dependency,
            });
          } else {
            log.warn(`Resource ${key} (${def.label}) failed`, {
              store: name,
              requestedBy: trace.requestedBy,
              ms: trace.ms,
              error: e,
              stillLoading: loadingLabels(),
            });
          }
          emit();
          throw e;
        },
      );
    // A failure is logged above; one nobody awaits is not an error twice.
    entry.promise.catch(() => {});
    return entry;
  }

  function get<K extends keyof V & string>(
    key: K,
    requestedBy: string,
  ): Promise<V[K]> {
    const hit = entries.get(key);
    if (hit) {
      if (!hit.trace.requestedBy.includes(requestedBy)) {
        hit.trace.requestedBy.push(requestedBy);
      }
      return hit.promise as Promise<V[K]>;
    }
    return start(key, requestedBy).promise as Promise<V[K]>;
  }

  const trace = () =>
    [...entries.values()].map(e => ({
      ...e.trace,
      requestedBy: [...e.trace.requestedBy],
    }));

  return {
    get,
    trace,
    value(key) {
      const entry = entries.get(key);
      if (!entry || entry.trace.state !== 'done') {
        throw new Error(
          `Resource ${key} read before it loaded (${entry?.trace.state ?? 'never asked for'})`,
        );
      }
      return entry.value as V[typeof key];
    },
    peek(key) {
      const entry = entries.get(key);
      return entry?.trace.state === 'done'
        ? (entry.value as V[typeof key])
        : undefined;
    },
    async load(requests) {
      reporting = true;
      const begun = performance.now();
      try {
        emit();
        const asked = requests.flatMap(([by, keys]) =>
          keys.map(key => get(key, by)),
        );
        // Everything asked is under way: say what the load waits for.
        emit();
        const results = await Promise.allSettled(asked);
        const failed = [
          ...new Set(
            [...entries.values()]
              .filter(e => e.trace.state === 'failed')
              .map(e => e.trace.key),
          ),
        ];
        const summary = {
          ms: Math.round(performance.now() - begun),
          resources: entries.size,
          slowest: [...entries.values()]
            .filter(e => e.trace.ms !== undefined)
            .sort((a, b) => (b.trace.ms ?? 0) - (a.trace.ms ?? 0))
            .slice(0, 5)
            .map(e => `${e.trace.key} ${e.trace.ms}ms`),
        };
        if (results.some(r => r.status === 'rejected')) {
          log.warn(`Loading the ${name} failed`, {
            ...summary,
            failed,
            trace: trace(),
          });
          throw new ResourceLoadError(failed);
        }
        log.info(`Loaded the ${name}`, summary);
      } finally {
        reporting = false;
      }
    },
  };
}
