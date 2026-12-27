import { findChildAccounts } from './balance-utils';

/**
 * AccountSelection is what the dashboard's account list has selected: any
 * number of accounts, and the net worth, which can be shown alone or together
 * with them. It is never empty: without accounts, the net worth is selected.
 */
export interface AccountSelection {
  netWorth: boolean;
  accounts: string[];
}

/** The selection the dashboard starts with and returns to when cleared. */
export const NET_WORTH_ONLY: AccountSelection = {
  netWorth: true,
  accounts: [],
};

/** isFiltered tells whether anything but the default is selected. */
export const isFiltered = (selection: AccountSelection): boolean =>
  selection.accounts.length > 0;

/** selectionCount counts the selected entries, the net worth included. */
export const selectionCount = (selection: AccountSelection): number =>
  selection.accounts.length + (selection.netWorth ? 1 : 0);

/**
 * toggleAccount selects an account or removes it from the selection. The first
 * account replaces the net worth, as next to it most accounts would be a flat
 * line; the net worth can then be added back. Removing the last account
 * returns to the net worth.
 */
export const toggleAccount = (
  selection: AccountSelection,
  account: string,
): AccountSelection => {
  if (selection.accounts.includes(account)) {
    const accounts = selection.accounts.filter((a) => a !== account);
    return accounts.length > 0 ? { ...selection, accounts } : NET_WORTH_ONLY;
  }
  return isFiltered(selection)
    ? { ...selection, accounts: [...selection.accounts, account] }
    : { netWorth: false, accounts: [account] };
};

/**
 * toggleNetWorth adds the net worth to the selected accounts or removes it.
 * While it is the only entry selected, it stays selected.
 */
export const toggleNetWorth = (
  selection: AccountSelection,
): AccountSelection =>
  isFiltered(selection)
    ? { ...selection, netWorth: !selection.netWorth }
    : selection;

/** countSelectedInside counts the selected accounts below an account. */
export const countSelectedInside = (
  selection: AccountSelection,
  account: string,
): number => findChildAccounts(account, selection.accounts).length;
