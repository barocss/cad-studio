import type { StudioTranslateFn } from '../i18n/StudioLocaleContext';

/**
 * Humanizes raw internal B-Rep face / topology identifiers (`n1.top`, `n1.side3`, `n2.bottom#1`,
 * `extrude.top`) into clean CAD UI labels (`Top Face`, `Side Face 4`, `Bottom Face`) without
 * leaking internal node/slot indices to end users.
 */
export function humanizeBrepFaceLabel(raw: string, t?: StudioTranslateFn): string {
  const cleaned = raw.trim();
  if (!cleaned) return t ? t('brepFace.selected') : 'Selected Face';
  const suffix = cleaned.includes('.') ? cleaned.slice(cleaned.lastIndexOf('.') + 1) : cleaned;
  const base = suffix.replace(/#\d+$/, '').toLowerCase();
  if (base === 'top' || base === 'cap_top') return t ? t('brepFace.top') : 'Top Face';
  if (base === 'bottom' || base === 'cap_bottom') return t ? t('brepFace.bottom') : 'Bottom Face';
  if (base === 'front') return t ? t('brepFace.front') : 'Front Face';
  if (base === 'back') return t ? t('brepFace.back') : 'Back Face';
  if (base === 'left') return t ? t('brepFace.left') : 'Left Face';
  if (base === 'right') return t ? t('brepFace.right') : 'Right Face';
  const faceNumMatch = /^face(\d+)$/.exec(base);
  if (faceNumMatch) {
    const num = Number(faceNumMatch[1]);
    return t ? t('brepFace.sideNum', { num }) : `Face ${num}`;
  }
  const sideMatch = /^side(\d+)$/.exec(base);
  if (sideMatch) {
    const num = Number(sideMatch[1]) + 1;
    return t ? t('brepFace.sideNum', { num }) : `Side Face ${num}`;
  }
  const boreMatch = /^(?:bore|hole|cyl|wall)(\d*)$/.exec(base);
  if (boreMatch) {
    if (boreMatch[1]) {
      const num = Number(boreMatch[1]) + 1;
      return t ? t('brepFace.cylindricalNum', { num }) : `Cylindrical Face ${num}`;
    }
    return t ? t('brepFace.cylindrical') : 'Cylindrical Face';
  }
  const filletMatch = /^(?:fillet|chamfer)(\d*)$/.exec(base);
  if (filletMatch) {
    const isFillet = base.startsWith('fillet');
    if (filletMatch[1]) {
      const num = Number(filletMatch[1]) + 1;
      return t
        ? t(isFillet ? 'brepFace.filletNum' : 'brepFace.chamferNum', { num })
        : `${isFillet ? 'Fillet Face' : 'Chamfer Face'} ${num}`;
    }
    return t ? t(isFillet ? 'brepFace.fillet' : 'brepFace.chamfer') : (isFillet ? 'Fillet Face' : 'Chamfer Face');
  }
  const readable = base.replace(/[_-]+/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase());
  if (readable.endsWith('Face')) return readable;
  return t ? t('brepFace.named', { name: readable }) : `${readable} Face`;
}
