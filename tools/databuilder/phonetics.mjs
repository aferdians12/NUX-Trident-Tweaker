/**
 * Double Metaphone + Auto-Alias Generator for Phase 4 & Phase 5
 *
 * Generates deterministic phonetic keys ("PRIMARY|SECONDARY" or "PRIMARY")
 * and clean, non-random-misspelling aliases (`source = "auto"`).
 */

const VOWELS = new Set(['A', 'E', 'I', 'O', 'U', 'Y']);

/**
 * Lightweight Double Metaphone encoder (returns "PRIMARY" or "PRIMARY|SECONDARY").
 * Handles common rock/metal spellings (PH->F, KN->N, SCH->SK/X, CH->K/X, C->K/S, etc.).
 */
export function doubleMetaphone(input) {
  const raw = String(input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
  if (!raw) return '';

  // Encode per whitespace word and join, or encode full squashed token
  let primary = '';
  let secondary = '';
  let idx = 0;
  const len = raw.length;
  const at = (i) => (i >= 0 && i < len ? raw[i] : '');
  const sliceAt = (start, n) => raw.slice(start, start + n);
  const isVowel = (i) => VOWELS.has(at(i));

  // Skip silent initial clusters
  if (['GN', 'KN', 'PN', 'WR', 'PS'].includes(sliceAt(0, 2))) {
    idx = 1;
  }
  if (at(0) === 'X') {
    primary += 'S';
    secondary += 'S';
    idx = 1;
  }

  while (idx < len && (primary.length < 8 || secondary.length < 8)) {
    const ch = at(idx);
    if (isVowel(idx)) {
      if (idx === 0) {
        primary += 'A';
        secondary += 'A';
      }
      idx++;
      continue;
    }

    switch (ch) {
      case 'B':
        primary += 'P';
        secondary += 'P';
        idx += at(idx + 1) === 'B' ? 2 : 1;
        break;
      case 'C':
        if (sliceAt(idx, 2) === 'CH') {
          primary += 'X';
          secondary += 'K';
          idx += 2;
        } else if (['CE', 'CI', 'CY'].includes(sliceAt(idx, 2))) {
          primary += 'S';
          secondary += 'S';
          idx += 1;
        } else if (sliceAt(idx, 2) === 'CK') {
          primary += 'K';
          secondary += 'K';
          idx += 2;
        } else {
          primary += 'K';
          secondary += 'K';
          idx += at(idx + 1) === 'C' ? 2 : 1;
        }
        break;
      case 'D':
        if (['DGE', 'DGI', 'DGY'].includes(sliceAt(idx, 3))) {
          primary += 'J';
          secondary += 'J';
          idx += 2;
        } else {
          primary += 'T';
          secondary += 'T';
          idx += at(idx + 1) === 'D' ? 2 : 1;
        }
        break;
      case 'F':
        primary += 'F';
        secondary += 'F';
        idx += at(idx + 1) === 'F' ? 2 : 1;
        break;
      case 'G':
        if (at(idx + 1) === 'H') {
          if (idx > 0 && !isVowel(idx - 1)) {
            idx += 2;
          } else {
            primary += 'K';
            secondary += 'K';
            idx += 2;
          }
        } else if (at(idx + 1) === 'N') {
          primary += 'N';
          secondary += 'KN';
          idx += 2;
        } else if (['GE', 'GI', 'GY'].includes(sliceAt(idx, 2))) {
          primary += 'J';
          secondary += 'K';
          idx += 1;
        } else {
          primary += 'K';
          secondary += 'K';
          idx += at(idx + 1) === 'G' ? 2 : 1;
        }
        break;
      case 'H':
        if ((idx === 0 || isVowel(idx - 1)) && isVowel(idx + 1)) {
          primary += 'H';
          secondary += 'H';
          idx += 2;
        } else {
          idx += 1;
        }
        break;
      case 'J':
        primary += 'J';
        secondary += 'H';
        idx += at(idx + 1) === 'J' ? 2 : 1;
        break;
      case 'K':
        primary += 'K';
        secondary += 'K';
        idx += at(idx + 1) === 'K' ? 2 : 1;
        break;
      case 'L':
        primary += 'L';
        secondary += 'L';
        idx += at(idx + 1) === 'L' ? 2 : 1;
        break;
      case 'M':
        primary += 'M';
        secondary += 'M';
        idx += at(idx + 1) === 'M' ? 2 : 1;
        break;
      case 'N':
        primary += 'N';
        secondary += 'N';
        idx += at(idx + 1) === 'N' ? 2 : 1;
        break;
      case 'P':
        if (at(idx + 1) === 'H') {
          primary += 'F';
          secondary += 'F';
          idx += 2;
        } else {
          primary += 'P';
          secondary += 'P';
          idx += at(idx + 1) === 'P' ? 2 : 1;
        }
        break;
      case 'Q':
        primary += 'K';
        secondary += 'K';
        idx += at(idx + 1) === 'Q' ? 2 : 1;
        break;
      case 'R':
        primary += 'R';
        secondary += 'R';
        idx += at(idx + 1) === 'R' ? 2 : 1;
        break;
      case 'S':
        if (sliceAt(idx, 3) === 'SCH') {
          primary += 'SK';
          secondary += 'X';
          idx += 3;
        } else if (sliceAt(idx, 2) === 'SH') {
          primary += 'X';
          secondary += 'X';
          idx += 2;
        } else {
          primary += 'S';
          secondary += 'S';
          idx += at(idx + 1) === 'S' ? 2 : 1;
        }
        break;
      case 'T':
        if (sliceAt(idx, 2) === 'TH') {
          primary += '0';
          secondary += 'T';
          idx += 2;
        } else if (['TIA', 'TIO'].includes(sliceAt(idx, 3))) {
          primary += 'X';
          secondary += 'X';
          idx += 3;
        } else {
          primary += 'T';
          secondary += 'T';
          idx += at(idx + 1) === 'T' ? 2 : 1;
        }
        break;
      case 'V':
        primary += 'F';
        secondary += 'F';
        idx += at(idx + 1) === 'V' ? 2 : 1;
        break;
      case 'W':
        if (isVowel(idx + 1)) {
          primary += 'A';
          secondary += 'F';
        }
        idx += 1;
        break;
      case 'X':
        primary += 'KS';
        secondary += 'KS';
        idx += at(idx + 1) === 'X' ? 2 : 1;
        break;
      case 'Z':
        primary += 'S';
        secondary += 'TS';
        idx += at(idx + 1) === 'Z' ? 2 : 1;
        break;
      default:
        idx += 1;
        break;
    }
  }

  return primary === secondary ? primary : `${primary}|${secondary}`;
}

export function stripAccents(str) {
  return String(str || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Generates deterministic `source="auto"` aliases for a band, guitarist, or song:
 *  a) no-space / hyphenated / punctuation-free forms
 *  b) leading "the " dropped or added (bands/songs)
 *  c) symbol variants: & / and / n / 'n', AC/DC -> acdc / ac dc
 *  d) abbreviations from abbreviations.json + initialisms for 3+ word names
 *  e) accent-free forms ("motorhead")
 * Does NOT generate random misspellings.
 */
export function generateAutoAliases(canonicalName, options = {}) {
  const { allowLeadingThe = true, abbreviationsMap = {} } = options;
  const out = new Set();
  const base = String(canonicalName || '').trim();
  if (!base) return [];

  const lower = base.toLowerCase();
  const ascii = stripAccents(lower);
  if (ascii !== lower) out.add(ascii);

  // Symbol variants (& <-> and <-> n <-> 'n', slash -> space/empty)
  const variants = new Set([ascii]);
  if (/\s&\s/.test(ascii)) {
    variants.add(ascii.replace(/\s&\s/g, ' and '));
    variants.add(ascii.replace(/\s&\s/g, ' n '));
    variants.add(ascii.replace(/\s&\s/g, " 'n' "));
  }
  if (/\sn'\s|\s'n'\s/.test(ascii)) {
    variants.add(ascii.replace(/\s'?n'\s/g, ' & '));
    variants.add(ascii.replace(/\s'?n'\s/g, ' and '));
    variants.add(ascii.replace(/\s'?n'\s/g, ' n '));
  }
  if (/\sand\s/.test(ascii)) {
    variants.add(ascii.replace(/\sand\s/g, ' & '));
    variants.add(ascii.replace(/\sand\s/g, ' n '));
  }
  if (/\//.test(ascii)) {
    variants.add(ascii.replace(/\//g, ' '));
    variants.add(ascii.replace(/\//g, ''));
  }

  // Leading "the " dropped/added
  if (allowLeadingThe) {
    for (const v of [...variants]) {
      if (v.startsWith('the ') && v.length > 5) {
        variants.add(v.slice(4).trim());
      } else if (!v.startsWith('the ') && v.includes(' ')) {
        variants.add(`the ${v}`);
      }
    }
  }

  for (const v of variants) {
    const collapsed = v.replace(/\s+/g, ' ').trim();
    if (collapsed && collapsed !== lower) out.add(collapsed);

    // No-punctuation space-separated form
    const noPunct = collapsed.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (noPunct && noPunct !== lower) out.add(noPunct);

    // Hyphenated form for multi-word names
    if (noPunct.includes(' ')) {
      out.add(noPunct.replace(/\s+/g, '-'));
    }

    // Squashed (no-space) form
    const squashed = noPunct.replace(/\s+/g, '');
    if (squashed.length >= 4 && squashed !== lower) {
      out.add(squashed);
    }
  }

  // Abbreviations from abbreviations.json
  for (const [abbr, target] of Object.entries(abbreviationsMap)) {
    if (String(target).toLowerCase() === lower) {
      out.add(abbr.toLowerCase());
    }
  }

  // Initialisms for 3+ word names (e.g. "Stone Temple Pilots" -> "stp", "Smells Like Teen Spirit" -> "slts")
  const words = ascii
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 3) {
    const init = words.map((w) => w[0]).join('');
    if (init.length >= 3) out.add(init);
  }

  out.delete(lower);
  return [...out].filter((a) => a.length >= 2);
}
