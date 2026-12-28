import {
  EXAMPLE_MARKER,
  exampleLedger,
  isBlankLedger,
  isExampleLedger,
  openingBalancesAccount,
} from '../src/example-ledger';
import { isInitialBalancesTransaction } from '../src/form-utils';
import { parse } from '../src/parser';
import { isDue, lastInstanceDate } from '../src/recurring';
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

describe('the recurring transactions of the example', () => {
  test.each([
    ['a weekday', '2026-12-16'],
    ['a Sunday', '2026-12-27'],
    ['a holiday', '2026-12-25'],
    ['the 31st', '2026-01-31'],
    ['the end of February', '2026-02-28'],
    ['24 days after the 31st', '2026-02-24'],
  ])('one is due on %s, the rent is not', (_, date) => {
    const settings = settingsWithDefaults({ holidayCountry: 'DE' });
    const txCache = parse(exampleLedger(settings, moment(date)), settings);
    expect(txCache.parsingErrors).toEqual([]);
    const [subscription, rent, ...others] = txCache.recurringTransactions;
    expect(others).toEqual([]);
    expect(subscription.nextDate).toBe(date);
    expect(isDue(subscription, date, 'DE')).toBe(true);
    expect(isDue(rent, date, 'DE')).toBe(false);
    // The rent was last paid from its schedule, a month before it is next due.
    const paid = lastInstanceDate(txCache.transactions, rent.id);
    expect(paid).toBe(moment(date).subtract(24, 'days').format('YYYY-MM-DD'));
    expect(rent.nextDate).toBe(
      moment(paid).add(1, 'month').format('YYYY-MM-DD'),
    );
  });

  test('use the account prefixes and the currency from the settings', () => {
    const settings = settingsWithDefaults({
      expenseAccountsPrefix: 'Ausgaben',
      liabilityAccountsPrefix: 'Schulden',
      currencySymbol: '€',
    });
    const contents = exampleLedger(settings, today);
    expect(contents).toContain('    Schulden:Credit Card    €-12.99\n');
    expect(contents).toContain('    Ausgaben:Entertainment\n');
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
