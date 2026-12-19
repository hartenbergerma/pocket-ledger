import { roundCents } from './generic-utils';
import type {
  AccountTypeLookup,
  EnhancedExpenseLine,
  EnhancedTransaction,
  TransactionCache,
} from './parser';
import type { ISettings } from './settings';
import {
  dealiasAccount,
  isRecurringInstance,
  kindFromAccounts,
  TransactionKind,
} from './transaction-utils';

/**
 * Pure helpers for the add/edit transaction form (src/ui/EditTransaction.tsx).
 * They hold no React or Obsidian state so they can be unit tested.
 */

const kindOrder: TransactionKind[] = ['expense', 'income', 'transfer'];

/** nextKind is the type the type button switches to: expense → income → transfer → expense. */
export const nextKind = (kind: TransactionKind): TransactionKind =>
  kindOrder[(kindOrder.indexOf(kind) + 1) % kindOrder.length];

export const kindName = (kind: TransactionKind): string =>
  kind === 'expense' ? 'Expense' : kind === 'income' ? 'Income' : 'Transfer';

/**
 * accountsKind returns the type the accounts make the transaction, or
 * undefined while any account is still empty (nothing to judge yet).
 */
export const accountsKind = (
  accounts: string[],
  accountType: AccountTypeLookup,
): TransactionKind | undefined => {
  if (accounts.length === 0 || accounts.some((a) => a.trim() === '')) {
    return undefined;
  }
  return kindFromAccounts(accounts, accountType);
};

/**
 * kindExplanation is the one-line note shown when the accounts make the
 * transaction a different type than the one chosen with the type button. It
 * names the account that decides the type.
 */
export const kindExplanation = (
  accounts: string[],
  kind: TransactionKind,
  accountType: AccountTypeLookup,
): string => {
  if (kind === 'income') {
    const account = accounts.find((a) => accountType(a) === 'income');
    return `${account} is an income account, so this is saved as income.`;
  }
  if (kind === 'expense') {
    const account = accounts.find((a) => accountType(a) === 'expense');
    return `${account} is an expense account, so this is saved as an expense.`;
  }
  return 'Neither account is an income or expense account, so this is saved as a transfer.';
};

export type BalanceState = 'balanced' | 'left' | 'over' | 'invalid';

/**
 * splitBalance compares the amounts of the "To" lines of a split with the
 * total. Lines without an amount share whatever is left (see
 * calcPlaceholderExpenseLineAmount), so with empty lines the split only fails
 * when the filled lines already add up to more than the total.
 */
export const splitBalance = (
  total: string,
  amounts: string[],
): { state: BalanceState; diff: number } => {
  const totalNum = parseFloat(total);
  const filled = amounts.filter((a) => a.trim() !== '');
  if (
    Number.isNaN(totalNum) ||
    filled.some((a) => Number.isNaN(parseFloat(a)))
  ) {
    return { state: 'invalid', diff: 0 };
  }
  const assigned = filled.reduce((sum, a) => sum + parseFloat(a), 0);
  const diff = roundCents(totalNum - assigned);
  const hasEmpty = filled.length < amounts.length;
  if (diff < 0) {
    return { state: 'over', diff: -diff };
  }
  if (diff > 0 && !hasEmpty) {
    return { state: 'left', diff };
  }
  return { state: 'balanced', diff: 0 };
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

/** The four account prefixes set in the settings, without a trailing colon. */
export interface AccountPrefixes {
  asset: string;
  liability: string;
  income: string;
  expense: string;
}

export const accountPrefixes = (settings: ISettings): AccountPrefixes => {
  const tidy = (prefix: string): string => prefix.trim().replace(/:+$/, '');
  return {
    asset: tidy(settings.assetAccountsPrefix),
    liability: tidy(settings.liabilityAccountsPrefix),
    income: tidy(settings.incomeAccountsPrefix),
    expense: tidy(settings.expenseAccountsPrefix),
  };
};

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
  const { asset, liability, income, expense } = prefixes;
  for (const prefix of [asset, liability, income, expense]) {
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

/** Which kind of form an account field is in, for the example in errors. */
export type FormKind = TransactionKind | 'initial-balances';

/**
 * examplePrefix is the account prefix the account field usually holds: an
 * expense is paid from an asset to an expense account, income goes from an
 * income account to an asset, and the rest moves between assets.
 */
export const examplePrefix = (
  kind: FormKind,
  isFrom: boolean,
  prefixes: AccountPrefixes,
): string => {
  if (kind === 'expense') {
    return isFrom ? prefixes.asset : prefixes.expense;
  }
  if (kind === 'income') {
    return isFrom ? prefixes.income : prefixes.asset;
  }
  return prefixes.asset;
};

/**
 * accountNameError explains why a typed account cannot be saved, or returns
 * undefined when it can. A new account must start with one of the account
 * prefixes set in the settings (or have a type declared in the file, or be
 * an equity account). Accounts already in the ledger, and the lines the form
 * opened with, are accepted as they are, so any ledger can be edited.
 */
export const accountNameError = (
  typed: string,
  kind: FormKind,
  isFrom: boolean,
  ctx: AccountNameContext,
): string | undefined => {
  const name = typed.trim();
  if (name === '' || ctx.existing.has(name) || ctx.unchanged.has(name)) {
    return undefined;
  }
  const full = resolveAccount(name, ctx);
  if (ctx.existing.has(full) || ctx.accountType(full) !== 'unknown') {
    return undefined;
  }
  const prefix = examplePrefix(kind, isFrom, ctx.prefixes);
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
 * balances: exactly one of its accounts is an equity account. Such a
 * transaction is edited in the initial balances form, with the equity account
 * as its fixed From. A transaction from a schedule is not one.
 */
export const isInitialBalancesTransaction = (
  tx: EnhancedTransaction,
  accountType: AccountTypeLookup,
): boolean =>
  !isRecurringInstance(tx) &&
  accountLines(tx).filter((l) => accountType(l.dealiasedAccount) === 'equity')
    .length === 1;

/**
 * equityLast moves the line with the equity account to the end, where the
 * form keeps its From line; the other lines keep their order.
 */
export const equityLast = <T>(
  lines: T[],
  isEquity: (line: T) => boolean,
): T[] => [...lines.filter((l) => !isEquity(l)), ...lines.filter(isEquity)];

/** sumAmounts adds up amount fields; empty or invalid ones count as 0. */
export const sumAmounts = (amounts: string[]): number =>
  roundCents(
    amounts.reduce((sum, a) => {
      const n = parseFloat(a);
      return Number.isNaN(n) ? sum : sum + n;
    }, 0),
  );
