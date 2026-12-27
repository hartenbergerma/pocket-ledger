/** The suggestion list shows at most this tall (about seven entries). */
export const MAX_LIST_HEIGHT = 240;
/** The list is at least this wide, even below a narrower field. */
export const MIN_LIST_WIDTH = 280;

export interface SuggestItem {
  value: string;
  // 0 for the main suggestions, 1 for the "other" group.
  group: 0 | 1;
  // The row for the typed text itself, when it is not an existing value.
  isNew?: boolean;
}

/** Compares names ignoring case and extra whitespace. */
const normalizeName = (s: string): string =>
  s.trim().replace(/\s+/g, ' ').toLocaleLowerCase();

const isLetterOrDigit = (c: string): boolean =>
  c.toLocaleLowerCase() !== c.toLocaleUpperCase() || /\d/.test(c);

/**
 * matchTier says how well a value matches the typed text, ignoring case:
 * 0 if the value starts with it ("ama" for "Amazon"), 1 if one of its words
 * does ("prime" for "Amazon Prime", "food" for "Expenses:Food"), 2 if it
 * contains it anywhere ("mazon" for "Amazon"), and 3 otherwise (a fuzzy
 * match, e.g. with a typo).
 */
export const matchTier = (value: string, query: string): 0 | 1 | 2 | 3 => {
  const v = normalizeName(value);
  const q = normalizeName(query);
  if (v.startsWith(q)) {
    return 0;
  }
  let at = v.indexOf(q);
  if (at < 0) {
    return 3;
  }
  while (at >= 0) {
    if (!isLetterOrDigit(v[at - 1])) {
      return 1;
    }
    at = v.indexOf(q, at + 1);
  }
  return 2;
};

/**
 * rankMatches orders the suggestions for the typed text: by matchTier, and
 * among equally good matches the most used value (per `usage`) first. Fuzzy
 * matches (tier 3) keep Fuse's ranking (`scores`, lower is better) and fall
 * back to usage only on a tie. Values with the same rank keep their order in
 * `candidates`. With an empty query every value matches equally, so the most
 * used come first.
 */
export const rankMatches = (
  candidates: SuggestItem[],
  query: string,
  usage: Map<string, number> | undefined,
  scores: Map<SuggestItem, number>,
): SuggestItem[] => {
  const blank = normalizeName(query) === '';
  const keyed = candidates.map((item, index) => ({
    item,
    index,
    tier: blank ? 0 : matchTier(item.value, query),
    uses: usage?.get(item.value) ?? 0,
    score: scores.get(item) ?? 1,
  }));
  keyed.sort((a, b) => {
    if (a.tier !== b.tier) {
      return a.tier - b.tier;
    }
    if (a.tier === 3 && a.score !== b.score) {
      return a.score - b.score;
    }
    if (a.uses !== b.uses) {
      return b.uses - a.uses;
    }
    if (a.score !== b.score) {
      return a.score - b.score;
    }
    return a.index - b.index;
  });
  return keyed.map((k) => k.item);
};

/**
 * withTypedValue puts what the user typed at the top of the suggestions, so
 * that it can be kept as a new value even when similar suggestions exist
 * (e.g. typing "Amazon" while "Amazon Prime" exists).
 *
 * If the typed text names an existing value (ignoring case and extra
 * whitespace), that value goes to the top instead, so Enter takes its
 * existing spelling rather than adding a near-duplicate. An empty query
 * leaves the matches as they are.
 */
export const withTypedValue = (
  matches: SuggestItem[],
  all: SuggestItem[],
  query: string,
): SuggestItem[] => {
  const typed = normalizeName(query);
  if (typed === '') {
    return matches;
  }
  const existing = all.find((i) => normalizeName(i.value) === typed);
  if (existing) {
    return [existing, ...matches.filter((i) => i !== existing)];
  }
  return [{ value: query.trim(), group: 0, isNew: true }, ...matches];
};

/**
 * defaultIndex is the row highlighted (and taken by Enter) for the typed
 * text. Without free text that is the best match. In a free-text field
 * (see withTypedValue) it is nothing while the field is empty; otherwise the
 * existing value named by the text, else the first suggestion that starts
 * with the text (the most used, as the list is ranked), and only if none does
 * the new value.
 *
 * With `preferExisting` (accounts, where a typo must not add a new one) the
 * best match is highlighted whenever there is one, even a fuzzy one (in an
 * empty field the most used), and the new value only without any match.
 */
export const defaultIndex = (
  items: SuggestItem[],
  query: string,
  freeText: boolean,
  preferExisting = false,
): number => {
  if (!freeText) {
    return 0;
  }
  if (preferExisting) {
    const best = items.findIndex((i) => !i.isNew);
    return best >= 0 ? best : 0;
  }
  if (normalizeName(query) === '') {
    return -1;
  }
  const start = items.findIndex(
    (i) => !i.isNew && matchTier(i.value, query) === 0,
  );
  return start >= 0 ? start : 0;
};
