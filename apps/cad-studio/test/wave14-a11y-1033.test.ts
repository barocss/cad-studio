import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const SRC_ROOT = path.resolve(process.cwd(), 'src');

function walkFiles(dir: string, ext: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, ext));
    else if (entry.name.endsWith(ext)) out.push(full);
  }
  return out;
}

/**
 * Strip single-line and block comments while preserving line count and string literals
 * so `<button>` mentioned in comments (e.g. `// zero raw <button>`) is not misclassified as JSX.
 */
function stripCommentsPreservingStrings(source: string): string {
  let out = '';
  let i = 0;
  let inStr: string | null = null;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === inStr) inStr = null;
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < source.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
    }
    out += ch;
    i++;
  }
  return out;
}

test('wave14 #1033: 0 raw <button> tags in src/ui and src/viewport lack both aria-label and title', () => {
  const files = [
    ...walkFiles(path.join(SRC_ROOT, 'ui'), '.tsx'),
    ...walkFiles(path.join(SRC_ROOT, 'viewport'), '.tsx'),
  ];

  const violations: string[] = [];
  let totalButtons = 0;

  for (const file of files) {
    const raw = fs.readFileSync(file, 'utf8');
    const src = stripCommentsPreservingStrings(raw);
    const re = /<button(?=[\s>])/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(src))) {
      totalButtons++;
      let i = match.index + 7;
      let braceDepth = 0;
      let inStr: string | null = null;
      while (i < src.length) {
        const ch = src[i];
        if (inStr) {
          if (ch === '\\') {
            i += 2;
            continue;
          }
          if (ch === inStr) inStr = null;
        } else {
          if (ch === '"' || ch === "'" || ch === '`') inStr = ch;
          else if (ch === '{') braceDepth++;
          else if (ch === '}') braceDepth--;
          else if (ch === '>' && braceDepth === 0) break;
        }
        i++;
      }
      const openTag = src.slice(match.index, i + 1);
      const hasAriaLabel = /\baria-label\s*=/.test(openTag);
      const hasTitle = /\btitle\s*=/.test(openTag);
      if (!hasAriaLabel && !hasTitle) {
        const line = raw.slice(0, match.index).split('\n').length;
        const rel = path.relative(SRC_ROOT, file);
        violations.push(`${rel}:${line}: ${openTag.replace(/\s+/g, ' ').slice(0, 120)}`);
      }
    }
  }

  assert.ok(totalButtons > 200, `Expected >200 <button> elements scanned, found ${totalButtons}`);
  assert.deepEqual(
    violations,
    [],
    `Found ${violations.length} raw <button> element(s) missing both aria-label and title:\n${violations.join('\n')}`,
  );
});

test('wave14 #1033: CSS files with outline:none provide visible keyboard focus rings and never strip :focus-visible outlines', () => {
  const cssFiles = walkFiles(SRC_ROOT, '.css');
  assert.ok(cssFiles.length > 0, 'Expected CSS files in src/');

  const bareFocusVisibleStrips: string[] = [];

  for (const file of cssFiles) {
    const css = fs.readFileSync(file, 'utf8');
    const rel = path.relative(SRC_ROOT, file);

    // Parse simple CSS blocks and ensure no :focus-visible rule strips outline with outline: none / 0
    const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = ruleRe.exec(css))) {
      const selector = m[1].trim();
      const body = m[2];
      if (/:focus-visible\b/.test(selector) && /outline\s*:\s*(?:none|0)\b/i.test(body)) {
        bareFocusVisibleStrips.push(`${rel}: ${selector}`);
      }
    }

    if (/outline\s*:\s*(?:none|0)\b/i.test(css)) {
      const hasVisibleFocusTreatment =
        /:focus-visible\b/.test(css) ||
        /:focus-within\b[\s\S]*?(?:box-shadow|border-color|outline\s*:\s*[^n0])/.test(css) ||
        /:focus\b[^{]*\{[^}]*box-shadow\s*:/.test(css);
      assert.ok(
        hasVisibleFocusTreatment,
        `${rel} uses outline: none/0 without any visible focus-ring treatment (:focus-visible, :focus-within, or :focus box-shadow)`,
      );
    }
  }

  assert.deepEqual(
    bareFocusVisibleStrips,
    [],
    `Found :focus-visible rule(s) stripping outline without replacement:\n${bareFocusVisibleStrips.join('\n')}`,
  );

  // Verify key keyboard focus rings are explicitly present in styles.css, constraints.css, and quickstart.css
  const stylesCss = fs.readFileSync(path.join(SRC_ROOT, 'styles.css'), 'utf8');
  for (const required of [
    '.viewport:focus-visible, .dw-canvas:focus-visible',
    '.cad-info-tip:focus-visible',
    '.tpl-card-btn:focus-visible',
    '.select-other-item:focus-visible',
    '.ctx-item:focus-visible',
    '.export-item:focus-visible',
    '.doc-tab:focus-within',
    '.palette-input:focus-within',
  ]) {
    assert.ok(stylesCss.includes(required), `styles.css should define visible focus ring for ${required}`);
  }

  const constraintsCss = fs.readFileSync(path.join(SRC_ROOT, 'ui/constraints.css'), 'utf8');
  assert.ok(constraintsCss.includes('.dim-edit:focus-visible'), 'constraints.css should define .dim-edit:focus-visible');

  const quickstartCss = fs.readFileSync(path.join(SRC_ROOT, 'ui/quickstart.css'), 'utf8');
  assert.ok(
    quickstartCss.includes('.quick-param-inline-input:focus-visible'),
    'quickstart.css should define .quick-param-inline-input:focus-visible',
  );
});
