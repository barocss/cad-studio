export interface AssemblyManualStep {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly parts: readonly string[];
  readonly note?: string;
}

export interface AssemblyManualLabels {
  readonly lang: string;
  readonly defaultTitle: string;
  readonly partsSummaryHeading: string;
  readonly noPartsListed: string;
  readonly partsLabel: string;
  readonly stepHeading: (num: number, title: string) => string;
  readonly stepFallbackTitle: (num: number) => string;
}

export interface AssemblyManualInput {
  readonly title: string;
  readonly subtitle?: string;
  readonly steps: readonly AssemblyManualStep[];
  readonly labels: AssemblyManualLabels;
}

export interface AssemblyManualDownload {
  readonly filename: string;
  readonly mimeType: 'text/html;charset=utf-8';
  readonly html: string;
  readonly stepCount: number;
  readonly uniquePartCount: number;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeFilenameSlug(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'assembly-manual';
}

/** Collects deduplicated part names across all assembly steps preserving first-seen order. */
export function collectUniqueManualParts(steps: readonly AssemblyManualStep[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const step of steps) {
    for (const part of step.parts) {
      const trimmed = part.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

/** Generates a self-contained, escaped HTML assembly manual from ordered assembly steps. */
export function buildAssemblyManualHtml(input: AssemblyManualInput): string {
  const { labels } = input;
  const lang = escapeHtml(labels.lang.trim() || 'en');
  const title = input.title.trim() || labels.defaultTitle;
  const parts = collectUniqueManualParts(input.steps);
  const partsHtml = parts.length > 0
    ? parts.map(p => `<li>${escapeHtml(p)}</li>`).join('\n      ')
    : `<li>${escapeHtml(labels.noPartsListed)}</li>`;

  const stepsHtml = input.steps.map((step, index) => {
    const num = index + 1;
    const stepTitle = step.title.trim() || labels.stepFallbackTitle(num);
    const stepParts = step.parts.length > 0
      ? `<p class="parts"><strong>${escapeHtml(labels.partsLabel)}</strong> ${step.parts.map(escapeHtml).join(', ')}</p>`
      : '';
    const desc = step.description?.trim()
      ? `<p>${escapeHtml(step.description.trim())}</p>`
      : '';
    const note = step.note?.trim()
      ? `<p class="note">${escapeHtml(step.note.trim())}</p>`
      : '';
    return [
      `<section class="step" data-step-index="${num}">`,
      `  <h2>${escapeHtml(labels.stepHeading(num, stepTitle))}</h2>`,
      desc ? `  ${desc}` : '',
      stepParts ? `  ${stepParts}` : '',
      note ? `  ${note}` : '',
      `</section>`,
    ].filter(Boolean).join('\n');
  }).join('\n');

  const subtitleHtml = input.subtitle?.trim()
    ? `<p class="subtitle">${escapeHtml(input.subtitle.trim())}</p>`
    : '';

  return [
    '<!doctype html>',
    `<html lang="${lang}">`,
    '<head>',
    '  <meta charset="utf-8">',
    `  <title>${escapeHtml(title)}</title>`,
    '  <style>',
    '    body { font-family: system-ui, -apple-system, sans-serif; max-width: 820px; margin: 2rem auto; padding: 0 1.25rem; color: #18181b; line-height: 1.5; }',
    '    h1 { margin-bottom: 0.25rem; }',
    '    .subtitle { color: #52525b; margin-top: 0; }',
    '    .step { border: 1px solid #e4e4e7; border-radius: 8px; padding: 1rem 1.25rem; margin: 1rem 0; }',
    '    .step h2 { margin: 0 0 0.5rem; font-size: 1.1rem; }',
    '    .parts { font-size: 0.92rem; color: #27272a; }',
    '    .note { font-size: 0.88rem; color: #71717a; border-left: 3px solid #2563eb; padding-left: 0.65rem; }',
    '  </style>',
    '</head>',
    '<body>',
    `  <h1>${escapeHtml(title)}</h1>`,
    subtitleHtml ? `  ${subtitleHtml}` : '',
    '  <section class="parts-list">',
    `    <h2>${escapeHtml(labels.partsSummaryHeading)}</h2>`,
    '    <ul>',
    `      ${partsHtml}`,
    '    </ul>',
    '  </section>',
    stepsHtml,
    '</body>',
    '</html>',
  ].filter(Boolean).join('\n');
}

/** Builds the complete downloadable HTML payload for an assembly manual. */
export function createAssemblyManualDownload(input: AssemblyManualInput): AssemblyManualDownload {
  const uniqueParts = collectUniqueManualParts(input.steps);
  return {
    filename: `${safeFilenameSlug(input.title)}.html`,
    mimeType: 'text/html;charset=utf-8',
    html: buildAssemblyManualHtml(input),
    stepCount: input.steps.length,
    uniquePartCount: uniqueParts.length,
  };
}

/** Triggers a browser download for a generated HTML assembly manual; returns false if unavailable. */
export function downloadAssemblyManual(payload: AssemblyManualDownload): boolean {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return false;
  }
  try {
    const blob = new Blob([payload.html], { type: payload.mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = payload.filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}
