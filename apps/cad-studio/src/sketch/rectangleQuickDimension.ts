export interface QuickRectangleSize {
  widthMm: number;
  heightMm: number;
  areaMm2: number;
}

export function applyRectangleQuickDimensions(
  currentWidthMm: number,
  currentHeightMm: number,
  widthText: string,
  heightText: string,
): QuickRectangleSize {
  const parsedW = Number(widthText.trim());
  const parsedH = Number(heightText.trim());
  const widthMm =
    Number.isFinite(parsedW) && parsedW > 0 ? parsedW : Math.max(0.5, currentWidthMm);
  const heightMm =
    Number.isFinite(parsedH) && parsedH > 0 ? parsedH : Math.max(0.5, currentHeightMm);

  return {
    widthMm,
    heightMm,
    areaMm2: Math.round(widthMm * heightMm * 100) / 100,
  };
}
