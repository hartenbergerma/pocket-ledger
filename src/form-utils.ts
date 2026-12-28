import { roundCents } from './generic-utils';
import type {
  AccountTypeLookup,
  EnhancedExpenseLine,
  EnhancedTransaction,
  TransactionCache,
} from './parser';
import type { ISettings } from './settings';
import { dealiasAccount, isRecurringInstance } from './transaction-utils';

/**
 * Pure helpers for the add/edit transaction form (src/ui/EditTransaction.tsx).
 * They hold no React or Obsidian state so they can be unit tested.
 */

/* ---------- Lines ---------- */

/**
 * The direction of a line in the form: money leaves its account (outgoing,
 * a negative amount in the file) or arrives in it (incoming, positive).
 */
export type Direction = 'out' | 'in';

/** otherDirection is what tapping a line's icon switches it to. */
export const otherDirection = (dir: Direction): Direction =>
  dir === 'out' ? 'in' : 'out';

/** directionOf is the direction of an amount as written in the file. */
export const directionOf = (amount: number): Direction =>
  amount < 0 ? 'out' : 'in';

/** signedAmount is a line's amount as written in the file. */
export const signedAmount = (dir: Direction, amount: number): number =>
  dir === 'out' ? -amount : amount;

/**
 * FILL_FORM_EVENT is the event the tour sends to a form (its `.ledger-form`
 * element) to fill in an example; its detail is a FormFill.
 */
export const FILL_FORM_EVENT = 'ledger-fill-form';

/**
 * RESET_FORM_EVENT is the event the tour sends to a form to undo everything
 * that was entered in it: it is then as when it was opened.
 */
export const RESET_FORM_EVENT = 'ledger-reset-form';

export interface FormFill {
  payee: string;
  /** Amounts without a sign; an empty one is filled in by the form. */
  lines: { dir: Direction; account: string; amount: string }[];
}

/**
 * How the lines of the form balance:
 * - open: two or more amounts are empty, so nothing can be filled in yet;
 * - balanced: outgoing and incoming match, with `fill` the amount the one
 *   empty line takes (if one is empty);
 * - unbalanced: they do not, `more` says which side is larger, by `diff`;
 * - invalid: an amount is not a number.
 */
export type LinesBalance =
  | { state: 'open' }
  | { state: 'balanced'; fill?: { index: number; amount: number } }
  | { state: 'unbalanced'; more: Direction; diff: number }
  | { state: 'invalid' };

/**
 * linesBalance compares the outgoing and the incoming amounts. The last
 * empty amount balances the others. An amount typed with a minus counts for
 * the other direction (the form switches the line when the field is left).
 */
export const linesBalance = (
  lines: { dir: Direction; amount: string }[],
): LinesBalance => {
  const empty = lines
    .map((line, index) => (line.amount.trim() === '' ? index : -1))
    .filter((index) => index !== -1);
  const typed = lines.filter((line) => line.amount.trim() !== '');
  if (typed.some((line) => Number.isNaN(parseFloat(line.amount)))) {
    return { state: 'invalid' };
  }
  if (empty.length > 1) {
    return { state: 'open' };
  }
  // Incoming minus outgoing.
  const diff = roundCents(
    typed.reduce(
      (sum, line) => sum + signedAmount(line.dir, parseFloat(line.amount)),
      0,
    ),
  );
  if (empty.length === 1) {
    const index = empty[0];
    const amount = lines[index].dir === 'in' ? -diff : diff;
    if (amount >= 0) {
      return { state: 'balanced', fill: { index, amount } };
    }
  } else if (diff === 0) {
    return { state: 'balanced' };
  }
  return {
    state: 'unbalanced',
    more: diff > 0 ? 'in' : 'out',
    diff: Math.abs(diff),
  };
};

/**
 * normalizeAmountInput accepts what people type into an amount field on any
 * keyboard: a decimal comma becomes a point and anything other than digits,
 * one point and a leading minus is dropped.
 */
export const normalizeAmountInput = (raw: string): string => {
  let s = raw.replace(/,/g, '.').replace(/[^0-9.-]/g, '');
  const negative = s.startsWith('-');
  s = s.replace(/-/g, '');
  const firstDot = s.indexOf('.');
  if (firstDot !== -1) {
    s = s.slice(0, firstDot + 1) + s.slice(firstDot + 1).replace(/\./g, '');
  }
  return (negative ? '-' : '') + s;
};

/** formatAmountInput tidies an amount when its field loses focus. */
export const formatAmountInput = (value: string): string => {
  const n = parseFloat(value);
  return value.trim() === '' || Number.isNaN(n) ? '' : n.toFixed(2);
};

/* ---------- Account names ---------- */

/** The account prefixes set in the settings, without a trailing colon. */
export interface AccountPrefixes {
  asset: string;
  liability: string;
  income: string;
  expense: string;
  equity: string;
}

/** tidyPrefix trims an account prefix and drops a trailing colon. */
export const tidyPrefix = (prefix: string): string =>
  prefix.trim().replace(/[:\s]+$/, '');

export const accountPrefixes = (settings: ISettings): AccountPrefixes => ({
  asset: tidyPrefix(settings.assetAccountsPrefix),
  liability: tidyPrefix(settings.liabilityAccountsPrefix),
  income: tidyPrefix(settings.incomeAccountsPrefix),
  expense: tidyPrefix(settings.expenseAccountsPrefix),
  equity: tidyPrefix(settings.equityAccountsPrefix),
});

/**
 * What the form knows when it checks an account name: the accounts already in
 * the ledger, the ones the form opened with, and how names are read.
 */
export interface AccountNameContext {
  /** The accounts used or declared in the ledger file (full names). */
  existing: Set<string>;
  /** The accounts of the lines as the form opened, as written. */
  unchanged: Set<string>;
  aliases: Map<string, string>;
  accountType: AccountTypeLookup;
  prefixes: AccountPrefixes;
}

/**
 * correctPrefixCase writes the first part of an account name the way its
 * account prefix is set: "expenses:Food" becomes "Expenses:Food".
 */
export const correctPrefixCase = (
  account: string,
  prefixes: AccountPrefixes,
): string => {
  const { asset, liability, income, expense, equity } = prefixes;
  for (const prefix of [asset, liability, income, expense, equity]) {
    if (prefix === '') {
      continue;
    }
    const head = account.slice(0, prefix.length);
    const rest = account.slice(prefix.length);
    if (
      head !== prefix &&
      head.toLowerCase() === prefix.toLowerCase() &&
      (rest === '' || rest.startsWith(':'))
    ) {
      return prefix + rest;
    }
  }
  return account;
};

// Whether a typed name is left as it is: an account the ledger or the form
// already has, or an alias (saved as typed).
const keptAsTyped = (name: string, ctx: AccountNameContext): boolean =>
  ctx.existing.has(name) ||
  ctx.unchanged.has(name) ||
  dealiasAccount(name, ctx.aliases) !== name;

/**
 * accountToSave returns the account name to write for what was typed into an
 * account field: trimmed and, for a new account, with its prefix's capitals.
 * Accounts already in the ledger and aliases are written as typed.
 */
export const accountToSave = (
  typed: string,
  ctx: AccountNameContext,
): string => {
  const name = typed.trim();
  return keptAsTyped(name, ctx) ? name : correctPrefixCase(name, ctx.prefixes);
};

/**
 * resolveAccount returns the full account name that what was typed stands
 * for: aliases resolved, a new account's prefix in its capitals. Its type is
 * the type of the typed account.
 */
export const resolveAccount = (
  typed: string,
  ctx: AccountNameContext,
): string => dealiasAccount(accountToSave(typed, ctx), ctx.aliases);

/** Which kind of line an account field is on, for the example in errors. */
export type LineKind = Direction | 'initial-balances';

/**
 * examplePrefix is the account prefix the account field usually holds: money
 * usually leaves an asset (outgoing) and arrives in an expense account
 * (incoming); initial balances are for assets.
 */
export const examplePrefix = (
  kind: LineKind,
  prefixes: AccountPrefixes,
): string => (kind === 'in' ? prefixes.expense : prefixes.asset);

/**
 * accountNameError explains why a typed account cannot be saved, or returns
 * undefined when it can: every account needs an account type, given by a
 * declaration in the file or by one of the account prefixes set in the
 * settings.
 */
export const accountNameError = (
  typed: string,
  kind: LineKind,
  ctx: AccountNameContext,
): string | undefined => {
  const name = typed.trim();
  if (name === '' || ctx.accountType(resolveAccount(name, ctx)) !== 'unknown') {
    return undefined;
  }
  const prefix = examplePrefix(kind, ctx.prefixes);
  const example = prefix === '' ? '' : `, for example ${prefix}:${name}`;
  return `“${name}” does not match any of the account prefixes set in the settings. Start the name with one of them${example}.`;
};

/**
 * initialBalanceAccountError explains why an account cannot get an initial
 * balance: only asset and liability accounts have one. Lines the form opened
 * with are accepted as they are.
 */
export const initialBalanceAccountError = (
  typed: string,
  ctx: AccountNameContext,
): string | undefined => {
  const name = typed.trim();
  if (name === '' || ctx.unchanged.has(name)) {
    return undefined;
  }
  const type = ctx.accountType(resolveAccount(name, ctx));
  if (type === 'asset' || type === 'liability' || type === 'unknown') {
    // An unknown account gets accountNameError's explanation instead.
    return undefined;
  }
  return `“${name}” is neither an asset nor a liability account. Initial balances can only be entered for asset and liability accounts.`;
};

/**
 * prefixSuggestions returns the account prefixes set in the settings, to
 * suggest them even before the ledger has accounts. Empty ones are left out.
 */
export const prefixSuggestions = (
  prefixes: AccountPrefixes,
  types: (keyof AccountPrefixes)[],
): string[] => types.map((type) => prefixes[type]).filter((p) => p !== '');

/**
 * subcategoryHint returns a note for an account that is only an account
 * prefix (e.g. "Expenses"), with a more specific name as an example; undefined
 * for any other account.
 */
export const subcategoryHint = (
  account: string,
  prefixes: AccountPrefixes,
): string | undefined => {
  const examples: [string, string][] = [
    [prefixes.asset, 'Checking'],
    [prefixes.liability, 'Credit Card'],
    [prefixes.income, 'Salary'],
    [prefixes.expense, 'Food'],
    [prefixes.equity, 'Withdrawals'],
  ];
  const match = examples.find(
    ([prefix]) => prefix !== '' && prefix === account,
  );
  return match
    ? `“${match[0]}” has no subcategory. Consider a more specific name, such as ${match[0]}:${match[1]}.`
    : undefined;
};

/* ---------- Initial balances ---------- */

/**
 * ledgerIsEmpty tells whether the ledger has no transactions yet (and none
 * that failed to read): the first transaction then records the initial
 * balances.
 */
export const ledgerIsEmpty = (txCache: TransactionCache): boolean =>
  txCache.transactions.length === 0 && txCache.parsingErrors.length === 0;

const accountLines = (tx: EnhancedTransaction): EnhancedExpenseLine[] =>
  tx.value.expenselines.filter(
    (line): line is EnhancedExpenseLine => 'account' in line,
  );

/**
 * isInitialBalancesTransaction tells whether a transaction records initial
 * balances: exactly one of its lines is on the opening balances account (see
 * openingBalancesAccount). Such a transaction is edited in the initial balances
 * form, with that line fixed. Other equity accounts are used like any account.
 * A transaction from a schedule is not one.
 */
export const isInitialBalancesTransaction = (
  tx: EnhancedTransaction,
  openingBalances: string,
): boolean =>
  !isRecurringInstance(tx) &&
  accountLines(tx).filter((l) => l.dealiasedAccount === openingBalances)
    .length === 1;

/**
 * openingBalancesFirst moves the opening balances line to the front, where the
 * initial balances form keeps it; the other lines keep their order.
 */
export const openingBalancesFirst = <T>(
  lines: T[],
  isOpening: (line: T) => boolean,
): T[] => [...lines.filter(isOpening), ...lines.filter((l) => !isOpening(l))];

/** A field of a line of the form. */
export interface LineField {
  line: number;
  field: 'account' | 'amount';
}

/**
 * nextEmptyField returns the field Enter moves on to: the first empty one
 * after `from` (null: from the top), line by line, account before amount.
 * Fixed lines are skipped, and so is the one empty amount that the form
 * fills in to balance the others (unless every amount is required, as for
 * initial balances). null when no field is left (Enter then goes to Add).
 */
export const nextEmptyField = (
  lines: { account: string; amount: string }[],
  from: LineField | null,
  options: { fixed?: (line: number) => boolean; amountsRequired?: boolean },
): LineField | null => {
  const empty = (s: string): boolean => s.trim() === '';
  const filledIn = (i: number): boolean =>
    !options.amountsRequired &&
    lines.every((l, j) => j === i || !empty(l.amount));
  const fields: LineField[] = lines.flatMap((_l, line) => [
    { line, field: 'account' as const },
    { line, field: 'amount' as const },
  ]);
  const start = from
    ? fields.findIndex((f) => f.line === from.line && f.field === from.field) +
      1
    : 0;
  return (
    fields.slice(start).find(({ line, field }) => {
      if (options.fixed?.(line)) {
        return false;
      }
      const l = lines[line];
      return field === 'account'
        ? empty(l.account)
        : empty(l.amount) && !filledIn(line);
    }) ?? null
  );
};
