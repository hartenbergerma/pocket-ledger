import { roundCents } from './generic-utils';
import type { AccountTypeLookup } from './parser';
import { kindFromAccounts, TransactionKind } from './transaction-utils';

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
