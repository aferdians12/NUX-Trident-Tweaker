/**
 * Layered typo-tolerant search (L0-L6) for guitar models and pickup models.
 * Reuses Double Metaphone phonetic keys and adaptive Damerau-Levenshtein thresholds.
 */

export const GUITAR_SEARCH_THRESHOLDS = {
  autoCorrectScore: 0.9,
  minGapToSecond: 0.1,
  askMinScore: 0.65,
  maxChoices: 4,
};

export interface SearchableItem {
  id: string;
  canonicalName: string;
  aliases: string[];
  phoneticKey?: string;
  priority?: number;
  owner?: boolean;
}

export interface SearchCandidate<T extends SearchableItem> {
  item: T;
  score: number;
  layer: "L1_EXACT" | "L2_TOKEN_PREFIX" | "L3_SQUASH" | "L4_FUZZY" | "L5_PHONETIC" | "L6_TRIGRAM";
  matchedText: string;
}

export function normalizeQuery(input: string): string {
  return String(input || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function squashQuery(input: string): string {
  return normalizeQuery(input).replace(/\s+/g, "");
}

export function doubleMetaphoneSimple(input: string): string {
  const raw = String(input || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  if (!raw) return "";
  let out = "";
  for (let i = 0; i < raw.length && out.length < 8; i++) {
    const ch = raw[i];
    if ("AEIOUY".includes(ch)) {
      if (i === 0) out += "A";
      continue;
    }
    if (ch === "P" && raw[i + 1] === "H") {
      out += "F";
      i++;
      continue;
    }
    if (ch === "C" && raw[i + 1] === "H") {
      out += "X";
      i++;
      continue;
    }
    if ("CKQ".includes(ch)) out += "K";
    else if (ch === "Z" || ch === "S") out += "S";
    else if ("DT".includes(ch)) out += "T";
    else if ("BFV".includes(ch)) out += "P";
    else if ("GJ".includes(ch)) out += "J";
    else out += ch;
  }
  return out;
}

function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function trigrams(s: string): Set<string> {
  const padded = `  ${s} `;
  const set = new Set<string>();
  for (let i = 0; i <= padded.length - 3; i++) {
    set.add(padded.slice(i, i + 3));
  }
  return set;
}

function trigramSimilarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) inter++;
  }
  const union = ta.size + tb.size - inter;
  return union === 0 ? 0 : inter / union;
}

function scorePair(
  qNorm: string,
  qSquashed: string,
  qTokens: string[],
  qPhonetic: string,
  targetRaw: string,
  isCanonical: boolean
): { score: number; layer: SearchCandidate<SearchableItem>["layer"] } | null {
  const tNorm = normalizeQuery(targetRaw);
  const tSquashed = squashQuery(targetRaw);
  if (!tNorm) return null;

  // L1: Exact
  if (qNorm === tNorm) {
    return { score: isCanonical ? 1.0 : 0.98, layer: "L1_EXACT" };
  }

  // L3: Squashed exact ("prssenf3", "lespaul")
  if (qSquashed.length >= 3 && qSquashed === tSquashed) {
    return { score: 0.96, layer: "L3_SQUASH" };
  }

  // L2: Token-set / order-independent / prefix ("les paul epiphone" -> "Epiphone Les Paul Standard")
  const tTokens = tNorm.split(" ").filter(Boolean);
  if (qTokens.length > 0 && tTokens.length > 0) {
    const matchedTokens = qTokens.filter((qt) =>
      tTokens.some((tt) => tt === qt || (qt.length >= 3 && (tt.startsWith(qt) || tSquashed.includes(qt))))
    );
    if (matchedTokens.length === qTokens.length) {
      const coverage = matchedTokens.length / Math.max(tTokens.length, qTokens.length);
      const score = Number((0.76 + 0.18 * coverage).toFixed(3));
      return { score, layer: "L2_TOKEN_PREFIX" };
    }
  }

  // <= 3 chars: exact/prefix only, no fuzzy
  if (qSquashed.length <= 3) return null;

  // L4: Damerau-Levenshtein with adaptive edit limits
  const maxEdits = qSquashed.length <= 5 ? 1 : qSquashed.length <= 9 ? 2 : 3;
  const dist = damerauLevenshtein(qSquashed, tSquashed);
  if (dist <= maxEdits) {
    const maxLen = Math.max(qSquashed.length, tSquashed.length);
    const sim = 1 - dist / maxLen;
    return { score: Number(Math.max(0.7, sim * 0.97).toFixed(3)), layer: "L4_FUZZY" };
  }

  // L5: Phonetic (Double Metaphone)
  const tPhonetic = doubleMetaphoneSimple(tNorm);
  if (qPhonetic && tPhonetic && qPhonetic === tPhonetic) {
    return { score: 0.75, layer: "L5_PHONETIC" };
  }

  // L6: Trigram similarity
  const tri = trigramSimilarity(qNorm, tNorm);
  if (tri >= 0.45) {
    return { score: Number((0.62 + tri * 0.25).toFixed(3)), layer: "L6_TRIGRAM" };
  }

  return null;
}

export function searchLayered<T extends SearchableItem>(
  query: string,
  items: T[],
  limit = 6
): SearchCandidate<T>[] {
  const qNorm = normalizeQuery(query);
  const qSquashed = squashQuery(query);
  if (!qNorm) return [];
  const qTokens = qNorm.split(" ").filter(Boolean);
  const qPhonetic = doubleMetaphoneSimple(qNorm);

  const results: SearchCandidate<T>[] = [];

  for (const item of items) {
    let best: SearchCandidate<T> | null = null;
    const candidates = [
      { text: item.canonicalName, canonical: true },
      ...item.aliases.map((a) => ({ text: a, canonical: false })),
    ];

    for (const c of candidates) {
      const hit = scorePair(qNorm, qSquashed, qTokens, qPhonetic, c.text, c.canonical);
      if (!hit) continue;
      if (!best || hit.score > best.score) {
        best = {
          item,
          score: hit.score,
          layer: hit.layer,
          matchedText: c.text,
        };
      }
    }

    if (best && best.score >= GUITAR_SEARCH_THRESHOLDS.askMinScore) {
      results.push(best);
    }
  }

  results.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.005) return b.score - a.score;
    // Owner guitars & lower priority number win ties
    const aOwner = a.item.owner ? 1 : 0;
    const bOwner = b.item.owner ? 1 : 0;
    if (bOwner !== aOwner) return bOwner - aOwner;
    return (a.item.priority ?? 100) - (b.item.priority ?? 100);
  });

  return results.slice(0, limit);
}
