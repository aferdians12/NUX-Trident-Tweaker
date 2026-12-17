/**
 * Pure anti-hallucination verification helpers (zero native/node:sqlite deps).
 */

export const MAX_WORDS_SNIPPET = 20;

export function normalizeForVerification(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function countWords(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Verifies that an evidence snippet actually appears in the fetched source text
 * and respects the <=20-word cap.
 */
export function verifySnippetInText(snippet, rawText) {
  if (!snippet || !rawText) return false;
  if (countWords(snippet) === 0 || countWords(snippet) > MAX_WORDS_SNIPPET) return false;
  const normSnippet = normalizeForVerification(snippet);
  const normText = normalizeForVerification(rawText);
  if (!normSnippet) return false;
  if (normText.includes(normSnippet)) return true;

  const sTokens = normSnippet.split(' ');
  const tTokens = normText.split(' ');
  if (sTokens.length < 3) return false;
  let matched = 0;
  let cursor = 0;
  for (const tok of sTokens) {
    const idx = tTokens.indexOf(tok, cursor);
    if (idx !== -1 && idx - cursor <= 4) {
      matched++;
      cursor = idx + 1;
    }
  }
  return matched / sTokens.length >= 0.85;
}

/**
 * Extracts a verbatim snippet (<= maxWords) around a regex match index from raw text.
 */
export function extractVerbatimSnippet(rawText, matchIndex, matchLength, maxWords = 16) {
  const cleanText = rawText.replace(/\s+/g, ' ');
  const startChar = Math.max(0, matchIndex - 120);
  const endChar = Math.min(cleanText.length, matchIndex + matchLength + 120);
  const slice = cleanText.slice(startChar, endChar).trim();
  const words = slice.split(' ');
  if (words.length <= maxWords) return words.join(' ');

  const matchToken = cleanText.slice(matchIndex, matchIndex + matchLength).toLowerCase().split(' ')[0];
  let centerIdx = words.findIndex((w) => w.toLowerCase().includes(matchToken));
  if (centerIdx === -1) centerIdx = Math.floor(words.length / 2);
  const half = Math.floor(maxWords / 2);
  const from = Math.max(0, Math.min(words.length - maxWords, centerIdx - half));
  return words.slice(from, from + maxWords).join(' ');
}
