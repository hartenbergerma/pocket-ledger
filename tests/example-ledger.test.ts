import {
  EXAMPLE_MARKER,
  exampleLedger,
  isBlankLedger,
  isExampleLedger,
  openingBalancesAccount,
} from '../src/example-ledger';
import { isInitialBalancesTransaction } from '../src/form-utils';
import { parse } from '../src/parser';
import { settingsWithDefaults } from '../src/settings';
import * as moment from 'moment';

window.moment = moment;

const today = moment('2026-12-19');

describe('exampleLedger()', () => {
  test('is read without errors and recognised as the example', () => {
    const settings = settingsWithDefaults({});
    const contents = exampleLedger(settings, today);
    expect(contents.startsWith(EXAMPLE_MARKER)).toBe(true);
    const txCache = parse(contents, settings);
    expect(txCache.parsingErrors).toEqual([]);
    expect(txCache.isExample).toBe(true);
    expect(txCache.transactions.length).toBeGreaterThan(5);
  });

  test('starts with the initial balances, against the equity account', () => {
    const settings = settingsWithDefaults({});
    const txCache = parse(exampleLedger(settings, today), settings);
    const first = txCache.transactions.find(
      (tx) => tx.value.payee === 'Initial balances',
    );
    expect(first).toBeDefined();
    expect(
      first &&
        isInitialBalancesTransaction(first, openingBalancesAccount(settings)),
    ).toBe(true);
    // As the form writes them: the equity line on top, its amount derived.
    expect(first?.value.expenselines[0]).toMatchObject({
      account: 'Equity:Opening Balances',
      amount: -10830,
      derived: true,
    });
  });

  test('dates everything within the month before today', () => {
    const settings = settingsWithDefaults({});
    const txCache = parse(exampleLedger(settings, today), settings);
    txCache.transactions.forEach((tx) => {
      const date = moment(tx.value.date);
      expect(date.isBefore(today)).toBe(true);
      expect(date.isAfter(today.clone().subtract(1, 'month'))).toBe(true);
    });
  });

  test('uses the account prefixes and the currency from the settings', () => {
    const settings = settingsWithDefaults({
      assetAccountsPrefix: 'Vermögen',
      expenseAccountsPrefix: 'Ausgaben:',
      equityAccountsPrefix: 'Eigenkapital:',
      currencySymbol: '€',
    });
    const contents = exampleLedger(settings, today);
    expect(contents).toContain('Vermögen:Checking    €2450.00');
    expect(contents).toContain('Ausgaben:Food:Groceries');
    expect(contents).toContain('    Eigenkapital:Opening Balances\n');
    const txCache = parse(contents, settings);
    expect(txCache.assetAccounts).toContain('Vermögen:Savings');
    expect(txCache.expenseAccounts).toContain('Ausgaben:Housing:Rent');
  });
});

describe('isExampleLedger() and isBlankLedger()', () => {
  test('look at the first line and at whitespace', () => {
    expect(isExampleLedger(`  \n${EXAMPLE_MARKER} More.`)).toBe(true);
    expect(isExampleLedger(`; Mine\n${EXAMPLE_MARKER}`)).toBe(false);
    expect(isBlankLedger('\n  \n')).toBe(true);
    expect(isBlankLedger('x')).toBe(false);
  });
});
