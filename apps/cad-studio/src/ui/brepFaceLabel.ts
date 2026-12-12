/**
 * Humanizes raw internal B-Rep face / topology identifiers (`n1.top`, `n1.side3`, `n2.bottom#1`,
 * `extrude.top`) into clean CAD UI labels (`Top Face`, `Side Face 4`, `Bottom Face`) without
 * leaking internal node/slot indices to end users.
 */
export function humanizeBrepFaceLabel(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return 'Selected Face';
  const suffix = cleaned.includes('.') ? cleaned.slice(cleaned.lastIndexOf('.') + 1) : cleaned;
  const base = suffix.replace(/#\d+$/, '').toLowerCase();
  if (base === 'top' || base === 'cap_top') return 'Top Face';
  if (base === 'bottom' || base === 'cap_bottom') return 'Bottom Face';
  if (base === 'front') return 'Front Face';
  if (base === 'back') return 'Back Face';
  if (base === 'left') return 'Left Face';
  if (base === 'right') return 'Right Face';
  const sideMatch = /^side(\d+)$/.exec(base);
  if (sideMatch) return `Side Face ${Number(sideMatch[1]) + 1}`;
  const boreMatch = /^(?:bore|hole|cyl|wall)(\d*)$/.exec(base);
  if (boreMatch) return boreMatch[1] ? `Cylindrical Face ${Number(boreMatch[1]) + 1}` : 'Cylindrical Face';
  const filletMatch = /^(?:fillet|chamfer)(\d*)$/.exec(base);
  if (filletMatch) {
    const kind = base.startsWith('fillet') ? 'Fillet Face' : 'Chamfer Face';
    return filletMatch[1] ? `${kind} ${Number(filletMatch[1]) + 1}` : kind;
  }
  const readable = base.replace(/[_-]+/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase());
  return readable.endsWith('Face') ? readable : `${readable} Face`;
}
