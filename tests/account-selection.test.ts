import {
  AccountSelection,
  countSelectedInside,
  isFiltered,
  NET_WORTH_ONLY,
  selectionCount,
  toggleAccount,
  toggleNetWorth,
} from '../src/account-selection';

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
    expect(countSelectedInside(selection, 'Expenses')).toBe(3);
    // Neither the account itself nor one that only starts with its name.
    expect(countSelectedInside(selection, 'Expenses:Food')).toBe(1);
    expect(countSelectedInside(selection, 'Income')).toBe(0);
  });
});
