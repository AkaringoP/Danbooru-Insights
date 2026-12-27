import {describe, it, expect} from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const SRC_DIR = path.resolve(__dirname, '../../src');

/** Recursively collects all .ts files in a directory. */
function collectTsFiles(dir: string): {path: string; content: string}[] {
  const results: {path: string; content: string}[] = [];
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.name.endsWith('.ts')) {
      // Normalize to forward slashes so the '/core/'-style path matching
      // below behaves identically on Windows (path.join emits backslashes).
      results.push({
        path: full.replace(/\\/g, '/'),
        content: fs.readFileSync(full, 'utf-8'),
      });
    }
  }
  return results;
}

/**
 * Path of `filePath` relative to src/, always forward-slashed. `path.relative`
 * emits backslashes on Windows, which silently breaks `'apps/'`-style prefix
 * checks — a skipped filter reads as a passing test.
 */
function relFromSrc(filePath: string): string {
  return path.relative(SRC_DIR, filePath).replace(/\\/g, '/');
}

/** Extracts relative import paths from a file's content. */
function extractImports(content: string): string[] {
  const matches = content.matchAll(/from\s+['"](\.[^'"]+)['"]/g);
  return Array.from(matches).map(m => m[1]);
}

/**
 * Patterns that put script into markup, which Danbooru's CSP refuses to run
 * (see the rule-14 test): an `on*=` attribute inside an HTML tag in a
 * template string, an `on*` attribute set through setAttribute / d3 `.attr`,
 * and a `javascript:` URL in a string literal.
 */
const INLINE_SCRIPT_PATTERNS: RegExp[] = [
  /<[a-z][^>]*\son[a-z]+\s*=/i,
  /(?:setAttribute|\.attr)\(\s*['"`]on[a-z]+['"`]/i,
  /['"`]\s*javascript:/i,
];

/** 1-based line numbers in `content` that carry inline script. */
function findInlineScriptLines(content: string): number[] {
  const hits: number[] = [];
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (
      trimmed.startsWith('//') ||
      trimmed.startsWith('*') ||
      trimmed.startsWith('/*')
    ) {
      continue;
    }
    if (INLINE_SCRIPT_PATTERNS.some(re => re.test(lines[i]))) hits.push(i + 1);
  }
  return hits;
}

describe('Architecture constraints', () => {
  const allFiles = collectTsFiles(SRC_DIR);

  it('core/ should not import from apps/', () => {
    const coreFiles = allFiles.filter(f => f.path.includes('/core/'));
    const violations: string[] = [];

    for (const file of coreFiles) {
      const imports = extractImports(file.content);
      for (const imp of imports) {
        if (imp.includes('/apps/') || imp.includes('../apps/')) {
          violations.push(`${relFromSrc(file.path)} imports "${imp}"`);
        }
      }
    }

    expect(
      violations,
      'core/ must not import from apps/. Move shared code to core/ or utils.',
    ).toEqual([]);
  });

  it('core/ should not import from ui/', () => {
    const coreFiles = allFiles.filter(f => f.path.includes('/core/'));
    const violations: string[] = [];

    for (const file of coreFiles) {
      const imports = extractImports(file.content);
      for (const imp of imports) {
        if (imp.includes('/ui/') || imp.includes('../ui/')) {
          violations.push(`${relFromSrc(file.path)} imports "${imp}"`);
        }
      }
    }

    expect(
      violations,
      'core/ must not import from ui/. Data layer should not depend on UI.',
    ).toEqual([]);
  });

  it('ui/ should not import from apps/', () => {
    const uiFiles = allFiles.filter(f => f.path.includes('/ui/'));
    const violations: string[] = [];

    for (const file of uiFiles) {
      const imports = extractImports(file.content);
      for (const imp of imports) {
        if (imp.includes('/apps/') || imp.includes('../apps/')) {
          violations.push(`${relFromSrc(file.path)} imports "${imp}"`);
        }
      }
    }

    expect(
      violations,
      'ui/ must not import from apps/. UI components should not depend on app orchestration.',
    ).toEqual([]);
  });

  it('apps/ should not import from main', () => {
    const appFiles = allFiles.filter(f => f.path.includes('/apps/'));
    const violations: string[] = [];

    for (const file of appFiles) {
      const imports = extractImports(file.content);
      for (const imp of imports) {
        // Match '../main' or './main' but not '../main/...' (which would be
        // a subdirectory, currently nonexistent but kept for safety).
        if (imp === '../main' || imp === './main') {
          violations.push(`${relFromSrc(file.path)} imports "${imp}"`);
        }
      }
    }

    expect(
      violations,
      'apps/ must not back-import from src/main.ts (the entry point). Shared helpers belong in core/ or ui/.',
    ).toEqual([]);
  });

  it('should not contain [key: string]: any index signatures', () => {
    const violations: string[] = [];

    for (const file of allFiles) {
      const lines = file.content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes('[key: string]: any')) {
          violations.push(`${relFromSrc(file.path)}:${i + 1}`);
        }
      }
    }

    expect(
      violations,
      'Use concrete types instead of [key: string]: any.',
    ).toEqual([]);
  });

  it('should not use raw fetch() — use RateLimitedFetch instead', () => {
    const violations: string[] = [];
    // Exclude: page-context.ts sends for rate-limiter.ts (whose own method
    // is named fetch), dev/ uses raw IDB+fetch
    // intentionally (diagnostic module must be app-independent)
    const filesToCheck = allFiles.filter(
      f =>
        !f.path.includes('rate-limiter.ts') &&
        !f.path.includes('page-context.ts') &&
        !f.path.includes('.test.') &&
        !f.path.includes('/dev/'),
    );

    for (const file of filesToCheck) {
      const lines = file.content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        // Match standalone fetch( but not this.rateLimiter.fetch( or rateLimiter.fetch(
        const line = lines[i];
        if (
          /(?<!rateLimiter\.)(?<!this\.)(?<!\.)\b(fetch|pageFetch)\s*\(/.test(
            line,
          ) &&
          !line.trim().startsWith('//') &&
          !line.trim().startsWith('*')
        ) {
          violations.push(`${relFromSrc(file.path)}:${i + 1}: ${line.trim()}`);
        }
      }
    }

    expect(
      violations,
      'Use this.rateLimiter.fetch() instead of raw fetch() to respect API rate limits.',
    ).toEqual([]);
  });

  it('should not use raw console.* — use createLogger instead', () => {
    const violations: string[] = [];
    // Allowed: logger.ts (defines the abstraction), perf-logger.ts (separate perf system),
    // dev/ (diagnostic module uses console-free panel, but may need console internally)
    const filesToCheck = allFiles.filter(
      f =>
        !f.path.includes('logger.ts') &&
        !f.path.includes('perf-logger.ts') &&
        !f.path.includes('/dev/') &&
        !f.path.includes('.test.'),
    );

    for (const file of filesToCheck) {
      const lines = file.content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (
          /\bconsole\.(log|error|warn|debug|info)\s*\(/.test(line) &&
          !line.trim().startsWith('//') &&
          !line.trim().startsWith('*')
        ) {
          violations.push(`${relFromSrc(file.path)}:${i + 1}: ${line.trim()}`);
        }
      }
    }

    expect(
      violations,
      'Use createLogger() from core/logger.ts instead of raw console.*.',
    ).toEqual([]);
  });

  // ─── T-27 — pattern guards against re-duplication of audit findings ───

  it('legacy NSFW localStorage keys must only appear in core/settings.ts (T-11 migration code)', () => {
    // F-DUP-9 recurrence guard. The migration code in core/settings.ts is
    // the only place that should still reference the pre-T-11 keys; any
    // other occurrence means new code is bypassing getNsfwEnabled() /
    // setNsfwEnabled() and risks the same split-key problem that audit
    // found between user-analytics and tag-analytics.
    const LEGACY_KEYS = [
      'danbooru_grass_nsfw_enabled',
      'tag_analytics_nsfw_enabled',
    ];
    const violations: string[] = [];

    for (const file of allFiles) {
      // settings.ts owns the migration (idempotent, runs once at startup).
      if (file.path.endsWith('/core/settings.ts')) continue;
      const lines = file.content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        for (const key of LEGACY_KEYS) {
          if (lines[i].includes(key)) {
            violations.push(
              `${relFromSrc(file.path)}:${i + 1}: ${lines[i].trim()}`,
            );
          }
        }
      }
    }

    expect(
      violations,
      'Legacy NSFW keys must only appear in core/settings.ts migration code. ' +
        'Read/write the NSFW flag via getNsfwEnabled()/setNsfwEnabled().',
    ).toEqual([]);
  });

  it('"/counts/posts.json" URL must be built by core/data-manager.ts fetchRemoteCount() helper', () => {
    // F-DUP-5 recurrence guard. 25 sites duplicated the same
    // `${baseUrl}/counts/posts.json?tags=${encodeURIComponent(...)}`
    // pattern; T-05 consolidated them into fetchRemoteCount(). Any new
    // raw URL string (outside JSDoc) means someone re-rolled the helper.
    const violations: string[] = [];

    for (const file of allFiles) {
      const rel = relFromSrc(file.path);
      // core/data-manager.ts owns the helper; dev/diagnostic.ts is
      // app-independent by design (see dev/ isolation rule above).
      if (
        file.path.endsWith('/core/data-manager.ts') ||
        file.path.includes('/dev/')
      ) {
        continue;
      }
      const lines = file.content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        // Skip pure-comment lines (line and block-comment continuation).
        if (
          trimmed.startsWith('//') ||
          trimmed.startsWith('*') ||
          trimmed.startsWith('/*')
        ) {
          continue;
        }
        if (lines[i].includes('/counts/posts.json')) {
          violations.push(`${rel}:${i + 1}: ${trimmed}`);
        }
      }
    }

    expect(
      violations,
      'Use fetchRemoteCount(rateLimiter, tags) from core/data-manager.ts ' +
        'instead of building /counts/posts.json URLs inline.',
    ).toEqual([]);
  });

  it('"/wiki_pages/" hrefs must encode the interpolated tag name', () => {
    // M-1 recurrence guard. Unlike the many `/posts/${id}` links (numeric ids,
    // inherently safe), a wiki-page path carries a TAG NAME — third-party text
    // that really does contain `/` (fate/grand_order) and angle brackets
    // (`>_<`, `<o>_<o>`). Unencoded, those break the link and the surrounding
    // markup. Two sites shipped that way before this rule existed.
    const violations: string[] = [];
    const hrefRe = /\/wiki_pages\/\$\{([^}]*)\}/g;

    for (const file of allFiles) {
      const lines = file.content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        hrefRe.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = hrefRe.exec(lines[i])) !== null) {
          // Either encoded inline, or a variable an encode call already built.
          if (m[1].includes('encodeURIComponent')) continue;
          const declRe = new RegExp(
            `(?:const|let)\\s+${m[1].trim()}\\s*=[^;]*encodeURIComponent`,
          );
          if (declRe.test(file.content)) continue;
          violations.push(
            `${relFromSrc(file.path)}:${i + 1}: ${lines[i].trim()}`,
          );
        }
      }
    }

    expect(
      violations,
      'Wrap the tag name in encodeURIComponent() before putting it in a ' +
        '/wiki_pages/ href.',
    ).toEqual([]);
  });

  it('only main.ts constructs a RateLimitedFetch — one bucket per tab', () => {
    // H-1 / G-1 recurrence guard. Every request of a tab must go through the
    // one limiter main.ts builds: a second bucket ignores TabCoordinator's
    // multi-tab split and the shared 429 pause, and adds its own full rate on
    // top. The constructors of DataManager, AnalyticsDataManager, the three
    // apps and UserAnalyticsDataService take the limiter as a required
    // argument (the type checker enforces passing one); this rule stops a
    // new bucket being built anywhere else to satisfy them — which is what
    // the old `rateLimiter ?? new RateLimitedFetch(…)` fallbacks did.
    const ctorRe = /new\s+RateLimitedFetch\s*\(/;
    const violations: string[] = [];
    let mainHits = 0;
    let scanned = 0;

    for (const file of allFiles) {
      const rel = relFromSrc(file.path);
      scanned++;
      const lines = file.content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (
          trimmed.startsWith('//') ||
          trimmed.startsWith('*') ||
          trimmed.startsWith('/*')
        ) {
          continue;
        }
        if (!ctorRe.test(lines[i])) continue;
        if (rel === 'main.ts') mainHits++;
        else violations.push(`${rel}:${i + 1}: ${trimmed}`);
      }
    }

    // Not a vacuous pass: the scan saw the source tree and the one real
    // construction in main.ts.
    expect(scanned).toBeGreaterThan(20);
    expect(mainHits).toBe(1);
    expect(
      violations,
      'Take the shared limiter as a constructor argument and pass it down ' +
        'from main.ts (e.g. `new AnalyticsDataManager(db, this.rateLimiter)`).',
    ).toEqual([]);
  });

  it('popover position formula (getBoundingClientRect + pageYOffset/pageXOffset) belongs to ui/popover-utils.ts', () => {
    // F-UNDER-4 recurrence guard. Four sites originally hand-rolled the
    // "target.getBoundingClientRect() + window.pageYOffset" combo for
    // popover anchoring; T-07 extracted calcPopoverPosition(). A new
    // occurrence outside the allowlist means someone reinvented it.
    //
    // Allowlist rationale:
    // - ui/popover-utils.ts — owns the helper.
    // - ui/approval-detail-popover.ts — kept its own anchored-card math
    //   because its anchor semantics differ from the generic helper
    //   (T-07 archive explicitly did not unify it).
    // - ui/graph-renderer.ts — heatmap cell tooltip positioning relative
    //   to dynamic CalHeatmap cells; not a popover anchor.
    const ALLOWLIST = [
      '/ui/popover-utils.ts',
      '/ui/approval-detail-popover.ts',
      '/ui/graph-renderer.ts',
    ];
    const violations: string[] = [];

    for (const file of allFiles) {
      if (ALLOWLIST.some(p => file.path.endsWith(p))) continue;
      const content = file.content;
      const usesPageOffset = /\bpage[XY]Offset\b/.test(content);
      const usesBoundingRect = /\bgetBoundingClientRect\s*\(/.test(content);
      if (usesPageOffset && usesBoundingRect) {
        violations.push(
          `${relFromSrc(file.path)}: combines ` +
            'getBoundingClientRect() with pageXOffset/pageYOffset',
        );
      }
    }

    expect(
      violations,
      'Use calcPopoverPosition(target) from ui/popover-utils.ts instead of ' +
        'recomputing the page-offset + rect formula inline.',
    ).toEqual([]);
  });

  it('no inline event handlers or javascript: URLs in markup (Danbooru CSP)', () => {
    // N-01 recurrence guard. Danbooru enforces a Content-Security-Policy
    // without 'unsafe-inline' in script-src since 2026-11-11 (danbooru
    // commit e0f459e). An `onclick="…"` / `onerror="…"` attribute in HTML we
    // inject silently does nothing: the monthly-bar link and the thumbnail
    // favicon fallback broke that way. Attach a listener instead (see
    // ui/thumb-fallback.ts and renderHistoryChart's delegated click).
    const violations: string[] = [];

    for (const file of allFiles) {
      for (const line of findInlineScriptLines(file.content)) {
        const text = file.content.split('\n')[line - 1].trim();
        violations.push(`${relFromSrc(file.path)}:${line}: ${text}`);
      }
    }

    // Vacuous-pass guard: the scan must actually have covered the source.
    expect(allFiles.length).toBeGreaterThan(50);
    expect(
      violations,
      "Inline handlers are blocked by Danbooru's CSP. Use addEventListener " +
        '(a delegated listener on a stable container works for innerHTML).',
    ).toEqual([]);
  });

  it('inline-script detector flags the pre-v9.11.4 patterns and ignores safe code', () => {
    // Self-test for the rule above, so a regex typo cannot turn it into a
    // silent pass. The flagged samples are the six lines it replaced.
    const flagged = [
      '      <g class="month-column" style="cursor: pointer;" onclick="window.open(\'${searchUrl}\', \'_blank\')">',
      '               <a href="/posts/${m.post.id}" target="_blank" style="cursor: pointer; pointer-events: all;" onclick="event.stopPropagation()">',
      '                <img src="${thumbUrl}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.onerror=null;this.src=\'/favicon.ico\';">',
      '                <img src="${getBestThumbnailUrl(tagData.latestPost)}" onerror="this.onerror=null;">',
      "    el.setAttribute('onclick', 'go()');",
      "    sel.attr('onmouseover', 'hi()');",
      '    a.href = "javascript:void(0)";',
    ];
    const safe = [
      '    btn.onclick = async e => {',
      '    nsfwCheck.onchange = e => {',
      "    chartWrapper.addEventListener('click', e => {",
      '      <g class="month-column" style="cursor: pointer;" data-search-url="${escapeHtml(searchUrl)}">',
      ' * `<img src="..." onerror="...">`-style escapes when a malicious or',
      '  // an inline onclick="…" would be blocked',
    ];
    for (const line of flagged) {
      expect(findInlineScriptLines(line), line).toEqual([1]);
    }
    for (const line of safe) {
      expect(findInlineScriptLines(line), line).toEqual([]);
    }
  });

  it('user dashboard widgets do not import each other', () => {
    // A widget is a file registry.ts imports (`./pie`); its family is that
    // file and any `<name>-*.ts` beside it (`pie-render`, `pie-helpers`).
    // What several widgets use lives in shared/. A widget that reached into
    // another one's files could not be turned off or moved on its own
    // (v10 stage 3).
    const widgetDir = 'apps/user-widgets/';
    const registry = allFiles.find(
      f => relFromSrc(f.path) === `${widgetDir}registry.ts`,
    );
    expect(registry, 'apps/user-widgets/registry.ts').toBeDefined();
    const widgets = extractImports(registry!.content)
      .filter(imp => /^\.\/[^/]+$/.test(imp))
      .map(imp => imp.slice(2));
    expect(widgets.length).toBeGreaterThanOrEqual(10);

    const familyOf = (name: string): string | undefined =>
      widgets
        .filter(w => name === w || name.startsWith(`${w}-`))
        .sort((a, b) => b.length - a.length)[0];

    const rootFiles = allFiles.filter(f => {
      const rel = relFromSrc(f.path);
      return (
        rel.startsWith(widgetDir) &&
        !rel.slice(widgetDir.length).includes('/') &&
        rel !== `${widgetDir}registry.ts`
      );
    });
    expect(rootFiles.length).toBeGreaterThanOrEqual(widgets.length);

    const violations: string[] = [];
    for (const file of rootFiles) {
      const rel = relFromSrc(file.path);
      const name = path.basename(rel, '.ts');
      const family = familyOf(name);
      if (!family) {
        violations.push(`${rel} belongs to no widget (move it to shared/)`);
        continue;
      }
      for (const imp of extractImports(file.content)) {
        const target = relFromSrc(path.resolve(path.dirname(file.path), imp));
        if (!target.startsWith(widgetDir)) continue;
        const rest = target.slice(widgetDir.length);
        if (rest.startsWith('shared/')) continue;
        if (familyOf(rest) !== family) {
          violations.push(`${rel} (${family}) imports "${imp}"`);
        }
      }
    }

    expect(
      violations,
      'A widget imports only its own files, shared/ and modules outside user-widgets/.',
    ).toEqual([]);
  });

  it('dev/ should not import from core/, ui/, or apps/', () => {
    const devFiles = allFiles.filter(f => f.path.includes('/dev/'));
    const violations: string[] = [];

    for (const file of devFiles) {
      const imports = extractImports(file.content);
      for (const imp of imports) {
        if (
          imp.includes('/core/') ||
          imp.includes('../core/') ||
          imp.includes('/ui/') ||
          imp.includes('../ui/') ||
          imp.includes('/apps/') ||
          imp.includes('../apps/')
        ) {
          violations.push(`${relFromSrc(file.path)} imports "${imp}"`);
        }
      }
    }

    expect(
      violations,
      'dev/ must be app-independent. Use raw browser APIs (indexedDB, fetch) instead of app modules.',
    ).toEqual([]);
  });
});
