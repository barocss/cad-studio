export interface PdfTextStrategy {
  requiresUnicodeFallback: boolean;
  strategy: 'standard-helvetica' | 'embedded-unicode-or-vector';
  substitutedChars: string[];
}

export function planPdfTextStrategy(texts: readonly string[]): PdfTextStrategy {
  const nonAscii = new Set<string>();
  for (const text of texts) {
    for (const ch of text) {
      const code = ch.codePointAt(0) ?? 0;
      if (code > 0x7f) {
        nonAscii.add(ch);
      }
    }
  }

  if (nonAscii.size === 0) {
    return {
      requiresUnicodeFallback: false,
      strategy: 'standard-helvetica',
      substitutedChars: [],
    };
  }

  return {
    requiresUnicodeFallback: true,
    strategy: 'embedded-unicode-or-vector',
    substitutedChars: Array.from(nonAscii),
  };
}
