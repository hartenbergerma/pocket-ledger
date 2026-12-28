import { makeTypeTree } from '../src/account-list';
import {
  AccountSelection,
  countSelectedInside,
  isFiltered,
  listedAccounts,
  NET_WORTH_ONLY,
  selectionCount,
  toggleAccount,
  toggleNetWorth,
} from '../src/account-selection';
import { parse } from '../src/parser';
import { settingsWithDefaults } from '../src/settings';
import * as moment from 'moment';

window.moment = moment;

const checking = 'Assets:Checking';
const groceries = 'Expenses:Food:Groceries';

describe('account selection', () => {
  test('the first account replaces the net worth', () => {
    expect(toggleAccount(NET_WORTH_ONLY, checking)).toEqual({
      netWorth: false,
      accounts: [checking],
    });
  });

  test('the net worth can be added to accounts and removed again', () => {
    const one = toggleAccount(NET_WORTH_ONLY, checking);
    const both = toggleNetWorth(one);
    expect(both).toEqual({ netWorth: true, accounts: [checking] });
    expect(toggleNetWorth(both)).toEqual(one);
  });

  test('further accounts are added next to the net worth', () => {
    const both: AccountSelection = { netWorth: true, accounts: [checking] };
    const all = toggleAccount(both, groceries);
    expect(all).toEqual({ netWorth: true, accounts: [checking, groceries] });
    expect(selectionCount(all)).toBe(3);
    expect(toggleAccount(all, checking)).toEqual({
      netWorth: true,
      accounts: [groceries],
    });
  });

  test('removing the last account returns to the net worth', () => {
    const one = toggleAccount(NET_WORTH_ONLY, checking);
    expect(isFiltered(one)).toBe(true);
    expect(toggleAccount(one, checking)).toEqual(NET_WORTH_ONLY);
    expect(toggleAccount(toggleNetWorth(one), checking)).toEqual(
      NET_WORTH_ONLY,
    );
    expect(isFiltered(NET_WORTH_ONLY)).toBe(false);
  });

  test('the net worth stays selected while it is the only entry', () => {
    expect(toggleNetWorth(NET_WORTH_ONLY)).toBe(NET_WORTH_ONLY);
  });

  test('counts the selected accounts below an account', () => {
    const selection: AccountSelection = {
      netWorth: true,
      accounts: [checking, groceries, 'Expenses:Food', 'Expenses:Foodcourt'],
    };
    const [expenses] = makeTypeTree(
      [groceries, 'Expenses:Food', 'Expenses:Foodcourt'],
      'expense',
      { accountType: () => 'expense', aliases: new Map() },
    );
    expect(countSelectedInside(selection, expenses)).toBe(3);
    // Neither the account itself nor one that only starts with its name.
    const food = expenses.subRows?.find(({ id }) => id === 'Expenses:Food');
    expect(food && countSelectedInside(selection, food)).toBe(1);
    // A selected account that is not in this tree does not count.
    expect(countSelectedInside(selection, { id: 'A', account: 'A' })).toBe(0);
  });
});

describe('listedAccounts()', () => {
  const txCache = parse(
    [
      'account Equity',
      'account Kapital ; type: E',
      '',
      '2026-01-01 Initial balances',
      '    Equity:Opening Balances',
      '    Assets:Checking    $100.00',
      '    Liabilities:Credit Card    $-20.00',
      '',
      '2026-01-02 Withdrawal',
      '    Assets:Checking    $-10.00',
      '    Kapital:Privat',
    ].join('\n'),
    settingsWithDefaults({}),
  );
  const others = ['Assets:Checking', 'Liabilities:Credit Card'];

  test('leaves out equity accounts, by prefix and by declared type', () => {
    expect(listedAccounts(txCache, NET_WORTH_ONLY, false)).toEqual(others);
  });

  test('lists every account with the setting on', () => {
    expect(listedAccounts(txCache, NET_WORTH_ONLY, true)).toEqual(
      txCache.accounts,
    );
    expect(txCache.accounts).toContain('Equity:Opening Balances');
  });

  test('keeps equity accounts listed while one is selected', () => {
    const select = (account: string): AccountSelection =>
      toggleAccount(NET_WORTH_ONLY, account);
    ['Equity:Opening Balances', 'Equity', 'Kapital:Privat'].forEach((a) =>
      expect(listedAccounts(txCache, select(a), false)).toEqual(
        txCache.accounts,
      ),
    );
    expect(listedAccounts(txCache, select(checking), false)).toEqual(others);
  });
});
