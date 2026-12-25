export interface FlatPatternLabelInput {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly fontSize: number;
}

export interface FlatPatternLabelPlacement {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

function estimateTextWidth(text: string, fontSize: number): number {
  let units = 0;
  for (const ch of text) {
    // CJK / full-width glyphs take ~1.05em; uppercase ASCII ~0.68em; lowercase/digits ~0.58em.
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x1100) units += 1.05;
    else if (code >= 65 && code <= 90) units += 0.68;
    else units += 0.58;
  }
  return Math.max(fontSize, units * fontSize);
}

function labelBox(x: number, y: number, text: string, fontSize: number): Box {
  const halfW = estimateTextWidth(text, fontSize) * 0.54 + fontSize * 0.25;
  const h = fontSize * 1.42;
  // Text is centered at x with dy="-0.4em", so its visual box sits slightly above y.
  return {
    x0: x - halfW,
    x1: x + halfW,
    y0: y - h * 1.18,
    y1: y - h * 0.12,
  };
}

function overlaps(a: Box, b: Box): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

export interface FlatPatternObstacleBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/**
 * Vertically separate overlapping bend/form SVG annotation labels in a Flat Pattern drawing
 * while keeping non-overlapping labels at their exact anchor coordinates.
 * Also avoids optional inner cutout obstacle boxes (e.g. Flat Cut holes/slots, #1397).
 */
export function layoutFlatPatternLabels(
  items: readonly FlatPatternLabelInput[],
  obstacles: readonly FlatPatternObstacleBox[] = [],
): Map<string, FlatPatternLabelPlacement> {
  const placed: Box[] = [...obstacles];
  const out = new Map<string, FlatPatternLabelPlacement>();

  for (const item of items) {
    const step = Math.max(0.5, item.fontSize * 1.4);
    let chosenY = item.y;
    let candidate = labelBox(item.x, chosenY, item.text, item.fontSize);

    if (placed.some(b => overlaps(b, candidate))) {
      for (let k = 1; k <= 12; k++) {
        const downY = item.y + k * step;
        const downBox = labelBox(item.x, downY, item.text, item.fontSize);
        if (!placed.some(b => overlaps(b, downBox))) {
          chosenY = downY;
          candidate = downBox;
          break;
        }
        const upY = item.y - k * step;
        const upBox = labelBox(item.x, upY, item.text, item.fontSize);
        if (!placed.some(b => overlaps(b, upBox))) {
          chosenY = upY;
          candidate = upBox;
          break;
        }
      }
    }

    placed.push(candidate);
    out.set(item.id, { id: item.id, x: item.x, y: chosenY });
  }

  return out;
}
