import type { AccountType, TransactionCache } from './parser';
import {
  dealiasAccount,
  makeAccountTree,
  Node,
  sortAccountTree,
} from './transaction-utils';

/**
 * What the dashboard's account list shows, without its looks: the accounts by
 * type and their amounts.
 */

export type ListedType = Exclude<AccountType, 'unknown'>;

/** The account types in the order of the list. */
export const LISTED_TYPES: ListedType[] = [
  'asset',
  'liability',
  'expense',
  'income',
  'equity',
];

/**
 * showsChange tells whether the accounts of a type show what was booked in the
 * time frame. The others show their balance at its end.
 */
export const showsChange = (type: ListedType): boolean =>
  type === 'income' || type === 'expense';

/**
 * makeTypeTree returns the accounts of one type as a tree. An account whose
 * subaccounts are of several types is part of the tree of each of them, so that
 * no amount mixes balances with income or expenses.
 */
export const makeTypeTree = (
  accounts: string[],
  type: ListedType,
  txCache: Pick<TransactionCache, 'accountType' | 'aliases'>,
): Node[] => {
  const nodes: Node[] = [];
  accounts
    .filter((account) => txCache.accountType(account) === type)
    .forEach((account) =>
      makeAccountTree(nodes, dealiasAccount(account, txCache.aliases)),
    );
  sortAccountTree(nodes);
  return nodes;
};

/**
 * sumAmounts returns the amount of every account of one type, including the
 * amounts of its subaccounts of that type.
 */
export const sumAmounts = (
  amounts: Map<string, number>,
  type: ListedType,
  txCache: Pick<TransactionCache, 'accountType'>,
): Map<string, number> => {
  const sums = new Map<string, number>();
  amounts.forEach((amount, account) => {
    if (txCache.accountType(account) !== type) {
      return;
    }
    let name = '';
    account.split(':').forEach((segment) => {
      name = name ? `${name}:${segment}` : segment;
      sums.set(name, (sums.get(name) ?? 0) + amount);
    });
  });
  return sums;
};
