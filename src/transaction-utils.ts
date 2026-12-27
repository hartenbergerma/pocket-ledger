import { prefixEditDistanceWithin, roundCents } from './generic-utils';
import {
  AccountTypeLookup,
  Commentline,
  EnhancedExpenseLine,
  EnhancedTransaction,
  TransactionCache,
} from './parser';
import type { Moment } from 'moment';

export const emptyTransaction: EnhancedTransaction = {
  type: 'tx',
  block: { firstLine: -1, lastLine: -1, block: '' },
  blockLine: -1,
  value: {
    date: '',
    payee: '',
    expenselines: [],
  },
};

/**
 * formatExpenseLines converts the expense (posting) lines of a transaction into
 * their string representation, in the order given. The line whose amount was
 * left empty (`derived`) is written without one, so that Ledger derives it;
 * every other amount is written out. Comment-only lines are preserved. This is
 * shared by both regular transactions and recurring transaction definitions.
 */
export const formatExpenseLines = (
  lines: (EnhancedExpenseLine | Commentline)[],
  currencySymbol: string,
): string =>
  lines
    .map((line) => {
      if (!('account' in line)) {
        return `    ; ${line.comment}`;
      }

      const currency = line.currency ? line.currency : currencySymbol;
      const symb = line.reconcile ? line.reconcile : ' ';
      const comment = line.comment ? `    ; ${line.comment}` : '';
      return line.derived
        ? `  ${symb} ${line.account}${comment}`
        : `  ${symb} ${line.account}    ${currency}${line.amount.toFixed(
            2,
          )}${comment}`;
    })
    .join('\n');

/**
 * formatTransaction converts a transaction object into the string
 * representation which can be stored in the Ledger file.
 */
export const formatTransaction = (
  tx: EnhancedTransaction,
  currencySymbol: string,
): string => {
  const joinedLines = formatExpenseLines(tx.value.expenselines, currencySymbol);
  // The transaction-level comment holds any memo text and the transaction's tag
  // (e.g. `; lunch #work`). It is written on the same line as the payee.
  const txComment = tx.value.comment ? `    ; ${tx.value.comment}` : '';
  return `\n${tx.value.date} ${tx.value.payee}${txComment}\n${joinedLines}`;
};

/** A posting reduced to what its type and total need: the full account name and the signed amount. */
export interface Posting {
  account: string;
  amount: number;
}

/**
 * What a transaction does with the user's money: its type and its total, as
 * the form and the lists show them (see formatTotal).
 */
export interface MoneyFlow {
  kind: TransactionKind;
  /**
   * expense: how much the user's own accounts lose together (negative);
   * income: how much they gain (positive); transfer between own accounts:
   * the amount moved (positive); initial balances: what the own accounts
   * hold together (negative when they owe more than they hold).
   */
  total: number;
}

/**
 * moneyFlow works out a transaction's type and total from the direction its
 * money takes: how much the user's own accounts (assets and liabilities)
 * change together. Money that leaves them makes an expense, money that
 * arrives in them income, and money that only moves between them a transfer
 * of the amount moved. So a refund (money back from an expense account) is
 * income, and a dinner paid with 55, of which a friend owes 25, is an expense
 * of 30. Initial balances (with an equity account) are a transfer of what the
 * own accounts hold together. accountType (see TransactionCache.accountType)
 * gives each account's type: its declared type, else the one its prefix
 * gives. The dashboard and the form only run once every account has a type
 * (see untypedAccounts).
 */
export const moneyFlow = (
  postings: Posting[],
  accountType: AccountTypeLookup,
): MoneyFlow => {
  const types = postings.map((p) => accountType(p.account));
  const own = roundCents(
    postings.reduce(
      (sum, p, i) =>
        types[i] === 'asset' || types[i] === 'liability' ? sum + p.amount : sum,
      0,
    ),
  );
  if (types.includes('equity')) {
    return { kind: 'transfer', total: own };
  }
  if (own < 0) {
    return { kind: 'expense', total: own };
  }
  if (own > 0) {
    return { kind: 'income', total: own };
  }
  const moved = roundCents(
    postings.reduce((sum, p) => (p.amount > 0 ? sum + p.amount : sum), 0),
  );
  return { kind: 'transfer', total: moved };
};

/**
 * untypedAccounts lists the ledger's accounts that have no account type
 * (neither a declaration nor an account prefix gives one), the most used
 * first. While there are any, the dashboard shows only what to do about them
 * and no transactions can be added.
 */
export const untypedAccounts = (txCache: TransactionCache): string[] =>
  txCache.accounts
    .filter((account) => txCache.accountType(account) === 'unknown')
    .sort(
      (a, b) =>
        (txCache.accountUsage.get(b) ?? 0) - (txCache.accountUsage.get(a) ?? 0),
    );

/**
 * formatTotal writes a total as the form and the lists show it: − for money
 * that leaves the user's own accounts, + for income, no sign for a transfer.
 * The color comes from the type.
 */
export const formatTotal = (flow: MoneyFlow, currency: string): string => {
  const sign = flow.total < 0 ? '−' : flow.kind === 'income' ? '+' : '';
  return `${sign}${currency}${Math.abs(flow.total).toFixed(2)}`;
};

const postingsOf = (tx: EnhancedTransaction): Posting[] =>
  tx.value.expenselines
    .filter((line): line is EnhancedExpenseLine => 'account' in line)
    .map((line) => ({ account: line.dealiasedAccount, amount: line.amount }));

/**
 * transactionFlow is the type and total of a transaction (see moneyFlow).
 * The parser has filled in the amount a line left empty.
 */
export const transactionFlow = (
  tx: EnhancedTransaction,
  accountType: AccountTypeLookup,
): MoneyFlow => moneyFlow(postingsOf(tx), accountType);

/**
 * getTotal returns the transaction's total as the form shows it (see
 * moneyFlow and formatTotal), with its currency. It assumes that all lines
 * use the same currency.
 */
export const getTotal = (
  tx: EnhancedTransaction,
  defaultCurrency: string,
  accountType: AccountTypeLookup,
): string =>
  formatTotal(
    transactionFlow(tx, accountType),
    getCurrency(tx, defaultCurrency),
  );

/**
 * getCurrency attempts to return the currency symbol used in this transaction.
 * It will return the currency symbol used by the first expense line that has
 * one. If no expense lines have a currency symbol, then the provided
 * defaultCurrency value will be returned.
 */
export const getCurrency = (
  tx: EnhancedTransaction,
  defaultCurrency: string,
): string => {
  for (let i = 0; i < tx.value.expenselines.length; i++) {
    const line = tx.value.expenselines[i];
    if ('currency' in line && line.currency) {
      return line.currency;
    }
  }
  return defaultCurrency;
};

/**
 * formatDisplayDate normalizes a transaction date from the ledger file for
 * display. The parser accepts both "-" and "/" as separators (and files
 * written by older plugin versions used "/"), but everything shown in the UI
 * uses the ISO format (YYYY-MM-DD).
 */
export const formatDisplayDate = (date: string): string =>
  window.moment(date).format('YYYY-MM-DD');

/** A use this many days old counts half as much as one from today. */
export const USAGE_HALF_LIFE_DAYS = 182.5;

/**
 * usageWeight is how much a use on `date` counts towards a payee's or
 * account's usage: 1 for today, halving every six months (exponential
 * decay), so what is used now ranks above what was used a lot long ago.
 * Future dates count as today. An unparsable date counts as 0.
 */
export const usageWeight = (date: Moment, now: Moment): number => {
  const ageDays = now.diff(date, 'days', true);
  if (Number.isNaN(ageDays)) {
    return 0;
  }
  return Math.pow(0.5, Math.max(ageDays, 0) / USAGE_HALF_LIFE_DAYS);
};

/**
 * usageScores adds up the usageWeight of each named use, by name.
 */
export const usageScores = (
  uses: { name: string; date: Moment }[],
  now: Moment,
): Map<string, number> => {
  const scores = new Map<string, number>();
  uses.forEach(({ name, date }) =>
    scores.set(name, (scores.get(name) ?? 0) + usageWeight(date, now)),
  );
  return scores;
};

/**
 * firstDate returns the date of the earliest transaction.
 */
export const firstDate = (txs: EnhancedTransaction[]): Moment =>
  txs.reduce((prev, tx) => {
    const current = window.moment(tx.value.date);
    return current.isSameOrBefore(prev) ? current : prev;
  }, window.moment());

/**
 * sortTransactionsForDisplay orders transactions for the transaction list:
 * newest date first, and for transactions sharing a date the most recently
 * added (the one later in the file) first. The input is expected to be in file
 * order, so the relative file position is used to break ties.
 */
export const sortTransactionsForDisplay = (
  txs: EnhancedTransaction[],
): EnhancedTransaction[] =>
  txs
    .map((tx, fileIndex) => ({ tx, fileIndex }))
    .sort((a, b) => {
      const aDate = window.moment(a.tx.value.date);
      const bDate = window.moment(b.tx.value.date);
      if (aDate.isSame(bDate)) {
        return b.fileIndex - a.fileIndex;
      }
      return aDate.isBefore(bDate) ? 1 : -1;
    })
    .map(({ tx }) => tx);

/**
 * shortenAccountName keeps only the last `segments` colon-separated segments
 * of an account name, e.g. ("Expenses:Housing:Rent", 2) → "Housing:Rent".
 * 0 (or more segments than the name has) keeps the full name.
 */
export const shortenAccountName = (
  account: string,
  segments: number,
): string => {
  if (segments <= 0) {
    return account;
  }
  return account.split(':').slice(-segments).join(':');
};

export type TransactionKind = 'income' | 'expense' | 'transfer';

/**
 * getTransactionKind is the type of a transaction: expense, income or
 * transfer, by the direction its money takes (see moneyFlow).
 */
export const getTransactionKind = (
  tx: EnhancedTransaction,
  accountType: AccountTypeLookup,
): TransactionKind => transactionFlow(tx, accountType).kind;

/**
 * isFutureTransaction returns true when the transaction is dated after today.
 */
export const isFutureTransaction = (tx: EnhancedTransaction): boolean =>
  window.moment(tx.value.date).isAfter(window.moment(), 'day');

export const valueForAccount = (
  tx: EnhancedTransaction,
  account: string,
): number => {
  for (let i = 0; i < tx.value.expenselines.length; i++) {
    const line = tx.value.expenselines[i];
    if (!('account' in line)) {
      continue;
    }
    if (line.account === account || line.dealiasedAccount === account) {
      return i + 1 === tx.value.expenselines.length
        ? -1 * line.amount // On the last line
        : line.amount;
    }
  }
  return 0;
};

export type Filter = (tx: EnhancedTransaction) => boolean;

/**
 * filterByAccount accepts an account name and attempts to match to
 * transactions. Checks both account name an dealiased acocunt name.
 */
export const filterByAccount =
  (account: string): Filter =>
  (tx: EnhancedTransaction): boolean =>
    tx.value.expenselines.some(
      (line) =>
        ('account' in line && line.account.startsWith(account)) ||
        ('dealiasedAccount' in line &&
          line.dealiasedAccount.startsWith(account)),
    );

export const filterByPayeeExact =
  (account: string): Filter =>
  (tx: EnhancedTransaction): boolean =>
    tx.value.payee === account;

/**
 * A tag is a hashtag-style label (e.g. `#vacation`) stored within a
 * transaction's comment to categorize it. A comment may contain both a memo and
 * a tag, for example `lunch with team #work`. Tags are whitespace-delimited
 * tokens which begin with `#`.
 */

/**
 * sanitizeTag normalizes a raw tag (as typed by the user or read from a
 * comment) into a canonical tag name without the leading `#`. A leading `#` and
 * surrounding whitespace are removed, internal whitespace is converted to
 * hyphens, and trailing punctuation is dropped.
 */
export const sanitizeTag = (raw: string): string =>
  raw
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, '-')
    .replace(/[.,;:!?]+$/, '');

/**
 * A transaction may link to one file in the vault (e.g. a photo of a receipt).
 * The link is stored as a wikilink holding the file's full vault path in the
 * transaction comment, e.g. `lunch #work [[Attachments/ledger/a b.jpg]]`. It
 * is removed before the comment is split into memo and tags, so paths may
 * contain spaces.
 */
const LINK_PATTERN = /\[\[([^\]]+)\]\]/;

/** stripLink removes the link (if any) from a comment. */
const stripLink = (comment: string): string =>
  comment.replace(new RegExp(LINK_PATTERN.source, 'g'), ' ');

/**
 * getLinkFromComment returns the vault path linked from a comment, or
 * undefined when it has no link.
 */
export const getLinkFromComment = (
  comment: string | undefined,
): string | undefined => {
  const match = comment?.match(LINK_PATTERN);
  const link = match?.[1].trim();
  return link ? link : undefined;
};

/**
 * getTagsFromComment extracts the tag names (without the leading `#`) from a
 * comment string, in the order they appear.
 */
export const getTagsFromComment = (comment: string | undefined): string[] => {
  if (!comment) {
    return [];
  }
  return stripLink(comment)
    .split(/\s+/)
    .filter((token) => token.length > 1 && token.startsWith('#'))
    .map((token) => sanitizeTag(token))
    .filter((tag) => tag.length > 0);
};

/**
 * getMemoFromComment returns the comment text with any tag tokens removed, i.e.
 * the "memo" portion of a comment that also contains a tag.
 */
export const getMemoFromComment = (comment: string | undefined): string => {
  if (!comment) {
    return '';
  }
  return stripLink(comment)
    .split(/\s+/)
    .filter((token) => !(token.length > 1 && token.startsWith('#')))
    .join(' ')
    .trim();
};

/**
 * formatComment combines a memo, a set of tags and an optional link back into a
 * single comment string suitable for storing in the ledger file. Returns
 * undefined when there is no memo, no tags and no link.
 */
export const formatComment = (
  memo: string,
  tags: string[],
  link?: string,
): string | undefined => {
  const parts = [
    memo.trim(),
    ...tags.map((tag) => `#${tag}`),
    link ? `[[${link}]]` : '',
  ].filter((part) => part.length > 0);
  return parts.length > 0 ? parts.join(' ') : undefined;
};

/**
 * getTransactionTags returns the list of tags applied to a transaction, parsed
 * from its comment.
 */
export const getTransactionTags = (tx: EnhancedTransaction): string[] =>
  getTagsFromComment(tx.value.comment);

/**
 * getTransactionLink returns the vault path of the file linked to a
 * transaction, or undefined when it has none.
 */
export const getTransactionLink = (
  tx: EnhancedTransaction,
): string | undefined => getLinkFromComment(tx.value.comment);

/**
 * Recurring transactions generated from a schedule are marked with a tag of the
 * form `recurring-<scheduleId>` stored alongside the transaction's other tags
 * (e.g. `lunch #work #recurring-ab12cd`). Keeping the marker in the normal tag
 * stream — rather than a separate comment — lets it round-trip with the memo and
 * other tags while remaining recognizable.
 */
export const RECURRING_TAG_PREFIX = 'recurring-';

export const recurringTagFor = (scheduleId: string): string =>
  `${RECURRING_TAG_PREFIX}${scheduleId}`;

export const isRecurringTag = (tag: string): boolean =>
  tag === 'recurring' || tag.startsWith(RECURRING_TAG_PREFIX);

/**
 * getVisibleTransactionTags returns a transaction's tags excluding the internal
 * recurring marker tag, for display next to the payee.
 */
export const getVisibleTransactionTags = (tx: EnhancedTransaction): string[] =>
  getTransactionTags(tx).filter((tag) => !isRecurringTag(tag));

/**
 * isRecurringInstance returns true when a transaction was generated from a
 * recurring schedule (it carries a recurring marker tag).
 */
export const isRecurringInstance = (tx: EnhancedTransaction): boolean =>
  getTransactionTags(tx).some(isRecurringTag);

/**
 * recurringInstanceId returns the schedule id a transaction was generated from,
 * or undefined when it is not a recurring instance.
 */
export const recurringInstanceId = (
  tx: EnhancedTransaction,
): string | undefined => {
  const tag = getTransactionTags(tx).find(isRecurringTag);
  return tag && tag.startsWith(RECURRING_TAG_PREFIX)
    ? tag.slice(RECURRING_TAG_PREFIX.length)
    : undefined;
};

/**
 * getTransactionTag returns the single (first) tag applied to a transaction, or
 * an empty string when it has none.
 */
export const getTransactionTag = (tx: EnhancedTransaction): string =>
  getTransactionTags(tx)[0] || '';

/**
 * filterByTag matches transactions which have been tagged with the provided
 * tag.
 */
export const filterByTag =
  (tag: string): Filter =>
  (tx: EnhancedTransaction): boolean =>
    getTransactionTags(tx).includes(tag);

/**
 * getPostingsForPayee returns the (dealiased) accounts and amounts of the most
 * recent transaction with the provided payee, in the order they appear in the
 * transaction. Comment-only lines are ignored. The most recent transaction is
 * the one with the latest date, with ties broken by file order (later wins).
 *
 * This is used to pre-fill the account lines when a known payee is entered:
 * the sign of an amount says whether its line was outgoing or incoming. All
 * accounts are returned, so a payee used with more than two accounts gets
 * all of them again. If the payee has not been used before, an empty array is
 * returned.
 */
export const getPostingsForPayee = (
  txs: EnhancedTransaction[],
  payee: string,
): Posting[] => {
  const match = txs.reduce<EnhancedTransaction | undefined>((latest, tx) => {
    if (tx.value.payee !== payee) {
      return latest;
    }
    if (
      !latest ||
      window
        .moment(tx.value.date)
        .isSameOrAfter(window.moment(latest.value.date))
    ) {
      return tx;
    }
    return latest;
  }, undefined);

  return match ? postingsOf(match) : [];
};

/**
 * Searching. The search field is the single source of filtering for the
 * transaction and recurring lists. A query is split on whitespace into:
 *
 * - tags: tokens beginning with `#`. Every tag must match. `#recurring`
 *   matches anything recurring, and `#recurring-<id>` the transactions of one
 *   schedule (and that schedule itself).
 * - words: every other token. Every word must appear in the payee, the memo
 *   or a per-posting memo. Matching ignores case and accents and tolerates
 *   typos (see wordMatches).
 *
 * For example `#dog food` matches entries tagged `#dog` whose payee or memo
 * contains "food".
 */
export interface SearchQuery {
  tags: string[];
  words: string[];
}

export const parseSearchQuery = (query: string): SearchQuery => {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter((t) => t !== '');
  const isTag = (t: string): boolean => t.startsWith('#');
  return {
    tags: tokens
      .filter(isTag)
      .map((t) => sanitizeTag(t).toLowerCase())
      .filter((t) => t !== ''),
    words: tokens.filter((t) => !isTag(t)).map((t) => t.toLowerCase()),
  };
};

/**
 * Searchable is the part of a transaction or a recurring schedule that a
 * search looks at.
 */
export interface Searchable {
  payee: string;
  comment?: string;
  expenselines: (EnhancedExpenseLine | Commentline)[];
  isRecurring: boolean;
  /** The schedule a recurring transaction belongs to, or a schedule's id. */
  recurringId?: string;
}

export const searchableTx = (tx: EnhancedTransaction): Searchable => ({
  payee: tx.value.payee,
  comment: tx.value.comment,
  expenselines: tx.value.expenselines,
  isRecurring: isRecurringInstance(tx),
  recurringId: recurringInstanceId(tx),
});

export const searchableRecurring = (rt: {
  id: string;
  payee: string;
  comment?: string;
  expenselines: (EnhancedExpenseLine | Commentline)[];
}): Searchable => ({
  payee: rt.payee,
  comment: rt.comment,
  expenselines: rt.expenselines,
  isRecurring: true,
  recurringId: rt.id,
});

/** normalizeForSearch lowercases text and strips accents ("Café" → "cafe"). */
const normalizeForSearch = (text: string): string =>
  text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/**
 * maxTypos is how many edits a search word may be away from the text it
 * matches. Short words must match exactly to avoid noise.
 */
const maxTypos = (word: string): number =>
  word.length <= 3 ? 0 : word.length <= 6 ? 1 : 2;

/**
 * wordMatches reports whether a (normalized) search word matches a
 * (normalized) haystack: either it appears anywhere in it, or it is within a
 * few typos of the start of one of the haystack's words, so "amzon" finds
 * "Amazon" and "liefr" finds "Lieferando".
 */
export const wordMatches = (word: string, haystack: string): boolean => {
  if (haystack.includes(word)) {
    return true;
  }
  const max = maxTypos(word);
  if (max === 0) {
    return false;
  }
  return haystack
    .split(/[^\p{L}\p{N}]+/u)
    .some(
      (token) =>
        token.length >= word.length - max &&
        prefixEditDistanceWithin(word, token, max),
    );
};

export const matchesSearch = (
  entry: Searchable,
  query: SearchQuery,
): boolean => {
  const tags = getTagsFromComment(entry.comment).map((t) => t.toLowerCase());
  const tagMatches = (tag: string): boolean => {
    if (tag === 'recurring') {
      return entry.isRecurring;
    }
    if (tag.startsWith(RECURRING_TAG_PREFIX)) {
      return (
        entry.recurringId?.toLowerCase() ===
        tag.slice(RECURRING_TAG_PREFIX.length)
      );
    }
    return tags.includes(tag);
  };
  if (!query.tags.every(tagMatches)) {
    return false;
  }
  if (query.words.length === 0) {
    return true;
  }
  const haystack = [
    entry.payee,
    getMemoFromComment(entry.comment),
    ...entry.expenselines.map((line) => line.comment ?? ''),
  ].join('\n');
  const normalized = normalizeForSearch(haystack);
  return query.words.every((word) =>
    wordMatches(normalizeForSearch(word), normalized),
  );
};

/**
 * filterBySearch matches transactions against a search query (see
 * parseSearchQuery). An empty query matches everything.
 */
export const filterBySearch = (query: string): Filter => {
  const parsed = parseSearchQuery(query);
  return (tx: EnhancedTransaction): boolean =>
    matchesSearch(searchableTx(tx), parsed);
};

const sameToken = (a: string, b: string): boolean =>
  a.toLowerCase() === b.toLowerCase();

/**
 * toggleSearchToken removes `token` (e.g. `#dog`) from a query when it is
 * already there, and appends it otherwise.
 */
export const toggleSearchToken = (query: string, token: string): string => {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter((t) => t !== '');
  return tokens.some((t) => sameToken(t, token))
    ? tokens.filter((t) => !sameToken(t, token)).join(' ')
    : [...tokens, token].join(' ');
};

/**
 * addSearchToken appends `token` to a query unless it is already there.
 */
export const addSearchToken = (query: string, token: string): string =>
  searchHasToken(query, token) ? query : toggleSearchToken(query, token);

/** searchHasToken reports whether a query contains `token` (e.g. `#dog`). */
export const searchHasToken = (query: string, token: string): boolean =>
  query
    .trim()
    .split(/\s+/)
    .some((t) => sameToken(t, token));

export const filterByStartDate =
  (start: Moment): Filter =>
  (tx) =>
    start.isSameOrBefore(window.moment(tx.value.date));

export const filterByEndDate =
  (end: Moment): Filter =>
  (tx) =>
    end.isSameOrAfter(window.moment(tx.value.date));

/**
 * filterTransactions filters the provided transactions if _any_ of the provided
 * filters match. To _and_ filters, apply this function sequentially.
 */
export const filterTransactions = (
  txs: EnhancedTransaction[],
  ...filters: Filter[]
): EnhancedTransaction[] =>
  filters.length > 0 ? txs.filter((tx) => filters.some((fn) => fn(tx))) : txs;

export const dealiasAccount = (
  account: string,
  aliases: Map<string, string>,
): string => {
  const firstDelimeter = account.indexOf(':');
  if (firstDelimeter > 0) {
    const prefix = account.substring(0, firstDelimeter);
    if (aliases.has(prefix)) {
      return aliases.get(prefix) + account.substring(firstDelimeter);
    }
  }
  return aliases.get(account) || account;
};

export interface Node {
  id: string;
  account: string;
  subRows?: Node[];
  expanded?: boolean;
}

export const makeAccountTree = (
  nodes: Node[],
  newValue: string,
  parent?: string,
): void => {
  const parts = newValue.split(':');
  const fullName = parent ? `${parent}:${parts[0]}` : parts[0];
  let destNode = nodes.find((val) => val.account === parts[0]);

  if (!destNode) {
    destNode = { account: parts[0], id: fullName };
    nodes.push(destNode);
  }

  if (parts.length > 1) {
    if (!destNode.subRows) {
      destNode.subRows = [];
    }

    const newParent = parent ? `${parent}:${parts[0]}` : parts[0];
    makeAccountTree(destNode.subRows, parts.slice(1).join(':'), newParent);
  }
};

export const sortAccountTree = (nodes: Node[]): void => {
  nodes.sort((a: Node, b: Node): number =>
    a.account.localeCompare(b.account, 'en', { numeric: true }),
  );

  nodes.forEach((node) => {
    if (node.subRows) {
      sortAccountTree(node.subRows);
    }
  });
};
