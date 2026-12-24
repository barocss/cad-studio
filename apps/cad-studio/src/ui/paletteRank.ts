// The palette's order for what was typed (the coordinator's fix after Shaft's keywords put it first for "fillet"): a
// command whose label is the text first, then labels starting with it, then labels with a word starting with it,
// then labels holding it, and only then keyword and id matches — so a keyword never beats a command's own label.
// Within a rank, the commands that can run now first, then the toolbar's order.
import type { Command } from '@barocss/cad-model/app';

const WORD_SPLIT = /[\s\-–—/(),·_:.]+/;

/**
 * Short 1–2 char ASCII acronyms (e.g. "ik", "dh") must match at a word boundary
 * rather than inside an unrelated word like "spike" (#1484).
 */
function isShortAsciiAcronym(s: string): boolean {
  return s.length <= 2 && /^[a-z0-9]+$/.test(s);
}

/** How well a command's label (or localized label) (0 the best) or else its keywords and id (4) match `s` (lower case); null for no match. */
export function rankOf(
  c: Pick<Command, 'label' | 'keywords' | 'id'>,
  s: string,
  extraLabels?: readonly string[],
): number | null {
  if (!s) return 0;
  const canonical = c.label.toLowerCase();
  if (canonical === s) return 0;
  const shortAcronym = isShortAsciiAcronym(s);
  const labels = extraLabels?.length ? [c.label, ...extraLabels] : [c.label];
  let best: number | null = null;
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i]!.toLowerCase();
    const words = label.split(WORD_SPLIT).filter(Boolean);
    let rank: number | null = null;
    if (label === s) rank = i === 0 ? 0 : 0.5;
    else if (shortAcronym ? words[0] === s : label.startsWith(s)) rank = 1;
    else if (shortAcronym ? words.includes(s) : words.some(w => w.startsWith(s))) rank = 2;
    else if (!shortAcronym && label.includes(s)) rank = 3;
    if (rank !== null && (best === null || rank < best)) best = rank;
  }
  if (best !== null) return best;
  const meta = `${c.keywords ?? ''} ${c.id}`.toLowerCase();
  if (shortAcronym) {
    return meta.split(WORD_SPLIT).includes(s) ? 4 : null;
  }
  return meta.includes(s) ? 4 : null;
}

/** The commands matching `typed`, best first (indexing both English and optional localized labels, #470). */
export function paletteOrder<C extends Pick<Command, 'label' | 'keywords' | 'id'>>(
  list: readonly { c: C; ok: boolean; extraLabels?: readonly string[] }[],
  typed: string,
): { c: C; ok: boolean }[] {
  const s = typed.trim().toLowerCase(), out: { c: C; ok: boolean; rank: number; at: number }[] = [];
  list.forEach(({ c, ok, extraLabels }, at) => {
    const rank = rankOf(c, s, extraLabels);
    if (rank !== null) out.push({ c, ok, rank, at });
  });
  out.sort((x, y) => x.rank - y.rank || Number(y.ok) - Number(x.ok) || x.at - y.at);
  return out.map(({ c, ok }) => ({ c, ok }));
}
