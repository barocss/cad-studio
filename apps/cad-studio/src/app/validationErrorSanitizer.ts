export function sanitizeValidationErrorMessage(rawMessage: string): string {
  const cleaned = rawMessage
    .replace(/\bBarocssError\s*:\s*/gi, '')
    .replace(/^Error\s*:\s*/i, '')
    .replace(/^Invalid input\s*[:/-]?\s*/i, '')
    .replace(/\[[A-Z0-9_]{3,}\]\s*/g, '')
    .replace(/\bb\d+\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return cleaned || 'The requested change cannot be applied with the current input.';
}
