/**
 * In-memory console capture for the diagnostic panel.
 *
 * Mobile browsers have no DevTools, so WARN/ERROR lines such as the
 * worker-pool sync's `Page failed, stopping sync` are invisible there.
 * When the diagnostic gate is on, main.ts installs this capture before any
 * app runs; the panel's Logs section then reads the buffer back and the
 * Copy button exports it with the rest of the report.
 *
 * Captured:
 *   - every `console.warn` / `console.error` call (ours and anyone else's)
 *   - errors nobody caught, and promise rejections nobody handled
 *   - `console.log` / `console.info` / `console.debug` lines that carry our
 *     own `[DI:` or `[Perf` prefix (INFO / DEBUG / perf-logger output)
 *
 * The originals are always called through, so DevTools output is unchanged.
 * Like the rest of dev/, this module imports nothing from core/ui/apps — it
 * wraps console rather than hooking the app logger.
 */

export interface CapturedLog {
  /** Milliseconds since page load (performance.now()). */
  t: number;
  level: 'log' | 'info' | 'debug' | 'warn' | 'error';
  text: string;
}

const CAPACITY = 500;
const MAX_ARG_CHARS = 2000;
const OWN_PREFIXES = ['[DI:', '[Perf'];

const buffer: CapturedLog[] = [];
let installed = false;

/**
 * An error as "name: message". In a sandbox an error of the page's is no
 * `Error` of the script's, and as JSON it is `{}` (issue 83's report held
 * "Unhandled rejection: {}"), so an error is known by what it holds.
 */
function errorText(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return null;
  try {
    const {name, message} = value as {name?: unknown; message?: unknown};
    if (!(value instanceof Error) && typeof message !== 'string') return null;
    return `${typeof name === 'string' && name ? name : 'Error'}: ${String(message ?? '')}`;
  } catch {
    return null;
  }
}

/** The file and line an error was made at, without the path before them. */
function errorPlace(value: unknown): string {
  try {
    const stack = (value as {stack?: unknown} | null)?.stack;
    if (typeof stack !== 'string') return '';
    const place = /([^/\\\s@()]+:\d+):\d+\)?\s*$/m.exec(stack);
    return place ? ` (${place[1]})` : '';
  } catch {
    return '';
  }
}

/** Render one console argument as text, Error-aware and cycle-safe. */
export function formatLogArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  const asError = errorText(arg);
  if (asError !== null) return asError;
  if (arg === undefined) return 'undefined';
  let text: string;
  try {
    const seen = new WeakSet<object>();
    text = JSON.stringify(arg, (_key, value: unknown) => {
      const nested = errorText(value);
      if (nested !== null) return nested;
      if (typeof value === 'object' && value !== null) {
        if (seen.has(value)) return '[Circular]';
        seen.add(value);
      }
      return value;
    });
  } catch {
    text = String(arg);
  }
  if (text === undefined) text = String(arg);
  return text.length > MAX_ARG_CHARS
    ? `${text.slice(0, MAX_ARG_CHARS)}…`
    : text;
}

function record(level: CapturedLog['level'], args: unknown[]): void {
  buffer.push({
    t: performance.now(),
    level,
    text: args.map(formatLogArg).join(' '),
  });
  if (buffer.length > CAPACITY) buffer.shift();
}

function isOwnLine(args: unknown[]): boolean {
  const first = args[0];
  return (
    typeof first === 'string' && OWN_PREFIXES.some(p => first.startsWith(p))
  );
}

/**
 * Start mirroring console output into the ring buffer. Idempotent.
 */
export function installLogCapture(): void {
  if (installed) return;
  installed = true;

  const levels: CapturedLog['level'][] = [
    'log',
    'info',
    'debug',
    'warn',
    'error',
  ];
  for (const level of levels) {
    const original = console[level].bind(console);
    const alwaysCapture = level === 'warn' || level === 'error';
    console[level] = (...args: unknown[]) => {
      try {
        if (alwaysCapture || isOwnLine(args)) record(level, args);
      } catch {
        // Capture must never break the caller's logging.
      }
      original(...args);
    };
  }
  captureUncaught();
}

/**
 * An error nobody caught reaches the console without `console.error`, so the
 * buffer missed it: the page's `error` and `unhandledrejection` events. Not
 * in Firefox's sandbox (page-context.ts), where those events do not see the
 * script's own errors (checked in Firefox 162).
 */
function captureUncaught(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('error', event => {
    try {
      // A resource that failed to load is an event without a message.
      if (!event.message) return;
      const where = event.filename
        ? ` (${event.filename.split('/').pop()}:${event.lineno})`
        : '';
      record('error', [`Uncaught: ${event.message}${where}`]);
    } catch {
      /* never break the page */
    }
  });
  window.addEventListener('unhandledrejection', event => {
    try {
      const reason: unknown = event.reason;
      record('error', [
        'Unhandled rejection:',
        errorText(reason) === null
          ? reason
          : `${errorText(reason)}${errorPlace(reason)}`,
      ]);
    } catch {
      /* never break the page */
    }
  });
}

/** Snapshot of captured lines, oldest first. */
export function getCapturedLogs(): CapturedLog[] {
  return buffer.slice();
}

/** Test hook: empty the buffer without uninstalling. */
export function clearCapturedLogs(): void {
  buffer.length = 0;
}
