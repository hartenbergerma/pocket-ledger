import {
  AccountNameContext,
  accountNameError,
  accountPrefixes,
  accountsKind,
  accountToSave,
  correctPrefixCase,
  equityLast,
  formatAmountInput,
  FormKind,
  initialBalanceAccountError,
  isInitialBalancesTransaction,
  kindExplanation,
  ledgerIsEmpty,
  nextKind,
  normalizeAmountInput,
  prefixSuggestions,
  resolveAccount,
  splitBalance,
  subcategoryHint,
  sumAmounts,
} from '../src/form-utils';
import { parse } from '../src/parser';
import { settingsWithDefaults } from '../src/settings';
import * as moment from 'moment';

window.moment = moment;

const { accountType } = parse('', settingsWithDefaults({}));

describe('nextKind()', () => {
  test('cycles expense → income → transfer → expense', () => {
    expect(nextKind('expense')).toBe('income');
    expect(nextKind('income')).toBe('transfer');
    expect(nextKind('transfer')).toBe('expense');
  });
});

describe('accountsKind()', () => {
  test('is undefined while an account is missing', () => {
    expect(accountsKind([], accountType)).toBeUndefined();
    expect(accountsKind(['Expenses:Food', ''], accountType)).toBeUndefined();
    expect(accountsKind(['Expenses:Food', '  '], accountType)).toBeUndefined();
  });

  test('classifies complete account sets', () => {
    expect(
      accountsKind(['Expenses:Food', 'Assets:Checking'], accountType),
    ).toBe('expense');
    expect(
      accountsKind(['Assets:Checking', 'Income:Salary'], accountType),
    ).toBe('income');
    expect(
      accountsKind(['Assets:Savings', 'Assets:Checking'], accountType),
    ).toBe('transfer');
    // Paying off a credit card is a transfer.
    expect(
      accountsKind(['Liabilities:Visa', 'Assets:Checking'], accountType),
    ).toBe('transfer');
  });

  test('only matches whole account segments', () => {
    expect(
      accountsKind(['ExpensesOther:Food', 'Assets:Checking'], accountType),
    ).toBe('transfer');
  });

  test('declared account types take precedence over the prefixes', () => {
    const declared = parse(
      'account Ausgaben ; type: X\naccount Einnahmen ; type: R',
      settingsWithDefaults({}),
    ).accountType;
    expect(accountsKind(['Ausgaben:Food', 'Assets:Checking'], declared)).toBe(
      'expense',
    );
    expect(accountsKind(['Assets:Checking', 'Einnahmen'], declared)).toBe(
      'income',
    );
    expect(
      kindExplanation(
        ['Ausgaben:Food', 'Assets:Checking'],
        'expense',
        declared,
      ),
    ).toBe(
      'Ausgaben:Food is an expense account, so this is saved as an expense.',
    );
  });
});

describe('kindExplanation()', () => {
  test('names the account that decides the type', () => {
    expect(
      kindExplanation(
        ['Expenses:Food', 'Assets:Checking'],
        'expense',
        accountType,
      ),
    ).toBe(
      'Expenses:Food is an expense account, so this is saved as an expense.',
    );
    expect(
      kindExplanation(
        ['Assets:Checking', 'Income:Salary'],
        'income',
        accountType,
      ),
    ).toBe('Income:Salary is an income account, so this is saved as income.');
    expect(
      kindExplanation(
        ['Assets:Savings', 'Assets:Checking'],
        'transfer',
        accountType,
      ),
    ).toContain('saved as a transfer');
  });
});

describe('splitBalance()', () => {
  test('balanced when the filled amounts add up to the total', () => {
    expect(splitBalance('68.40', ['52.10', '16.30'])).toEqual({
      state: 'balanced',
      diff: 0,
    });
  });

  test('empty lines take the rest, so they balance', () => {
    expect(splitBalance('68.40', ['52.10', ''])).toEqual({
      state: 'balanced',
      diff: 0,
    });
    expect(splitBalance('68.40', ['', ''])).toEqual({
      state: 'balanced',
      diff: 0,
    });
  });

  test('reports what is left when every line is filled', () => {
    expect(splitBalance('68.40', ['50.00', '10.00'])).toEqual({
      state: 'left',
      diff: 8.4,
    });
  });

  test('reports what is over, with or without empty lines', () => {
    expect(splitBalance('68.40', ['60.00', '10.00'])).toEqual({
      state: 'over',
      diff: 1.6,
    });
    expect(splitBalance('10.00', ['12.00', ''])).toEqual({
      state: 'over',
      diff: 2,
    });
  });

  test('avoids floating point noise', () => {
    expect(splitBalance('0.3', ['0.1', '0.2']).state).toBe('balanced');
  });

  test('is invalid without a usable total or with a bad amount', () => {
    expect(splitBalance('', ['1.00', '']).state).toBe('invalid');
    expect(splitBalance('10', ['abc', '']).state).toBe('invalid');
  });
});

describe('normalizeAmountInput()', () => {
  test('accepts a decimal comma', () => {
    expect(normalizeAmountInput('12,50')).toBe('12.50');
  });

  test('drops stray characters and extra points', () => {
    expect(normalizeAmountInput('€ 1.2.3')).toBe('1.23');
    expect(normalizeAmountInput('12a')).toBe('12');
  });

  test('keeps a leading minus only', () => {
    expect(normalizeAmountInput('-5')).toBe('-5');
    expect(normalizeAmountInput('5-')).toBe('5');
  });
});

describe('formatAmountInput()', () => {
  test('formats to two decimals and clears unusable input', () => {
    expect(formatAmountInput('12.5')).toBe('12.50');
    expect(formatAmountInput('')).toBe('');
    expect(formatAmountInput('-')).toBe('');
  });
});

describe('account names', () => {
  const txCache = parse(
    [
      'alias c=Liabilities:Credit',
      'account Ausgaben ; type: X',
      '',
      '2026-01-01 Initial balances',
      '    Assets:Checking    $100.00',
      '    Equity:Opening Balances',
      '',
      '2026-01-02 Bakery',
      '    Brot    $3.00',
      '    Assets:Checking',
    ].join('\n'),
    settingsWithDefaults({}),
  );
  const ctx = (unchanged: string[] = []): AccountNameContext => ({
    existing: new Set(txCache.accounts),
    unchanged: new Set(unchanged),
    aliases: txCache.aliases,
    accountType: txCache.accountType,
    prefixes: accountPrefixes(settingsWithDefaults({})),
  });

  test('correctPrefixCase() fixes the capitals of a prefix only', () => {
    const prefixes = accountPrefixes(settingsWithDefaults({}));
    expect(correctPrefixCase('expenses:Food', prefixes)).toBe('Expenses:Food');
    expect(correctPrefixCase('ASSETS', prefixes)).toBe('Assets');
    expect(correctPrefixCase('expensesother:x', prefixes)).toBe(
      'expensesother:x',
    );
    expect(correctPrefixCase('Expenses:Food', prefixes)).toBe('Expenses:Food');
  });

  test('accountToSave() keeps existing accounts and aliases as typed', () => {
    expect(accountToSave(' expenses:Food ', ctx())).toBe('Expenses:Food');
    expect(accountToSave('c:Visa', ctx())).toBe('c:Visa');
    expect(accountToSave('Brot', ctx())).toBe('Brot');
  });

  test('resolveAccount() resolves aliases', () => {
    expect(resolveAccount('c:Visa', ctx())).toBe('Liabilities:Credit:Visa');
  });

  test('accountNameError() accepts accounts with a type or in the file', () => {
    expect(accountNameError('Expenses:Pets', 'expense', false, ctx())).toBe(
      undefined,
    );
    expect(accountNameError('expenses:Pets', 'expense', false, ctx())).toBe(
      undefined,
    );
    // An alias, a declared type, equity, and an account already in the file.
    expect(accountNameError('c:Visa', 'expense', true, ctx())).toBe(undefined);
    expect(accountNameError('Ausgaben:Miete', 'expense', false, ctx())).toBe(
      undefined,
    );
    expect(
      accountNameError('Equity:Adjustments', 'transfer', true, ctx()),
    ).toBe(undefined);
    expect(accountNameError('Brot', 'expense', false, ctx())).toBe(undefined);
    // A line as the form opened it.
    expect(accountNameError('Kasse', 'expense', true, ctx(['Kasse']))).toBe(
      undefined,
    );
  });

  test('accountNameError() refuses a new account without a prefix', () => {
    expect(accountNameError('Food', 'expense', false, ctx())).toBe(
      '“Food” does not match any of the account prefixes set in the settings. Start the name with one of them, for example Expenses:Food.',
    );
  });

  test('the example follows the type and the field', () => {
    const example = (kind: FormKind, isFrom: boolean): string | undefined =>
      accountNameError('X', kind, isFrom, ctx())?.match(
        /for example (.*)\.$/,
      )?.[1];
    expect(example('expense', true)).toBe('Assets:X');
    expect(example('expense', false)).toBe('Expenses:X');
    expect(example('income', true)).toBe('Income:X');
    expect(example('income', false)).toBe('Assets:X');
    expect(example('transfer', true)).toBe('Assets:X');
    expect(example('initial-balances', false)).toBe('Assets:X');
  });

  test('initialBalanceAccountError() accepts assets and liabilities only', () => {
    expect(initialBalanceAccountError('Assets:Cash', ctx())).toBe(undefined);
    expect(initialBalanceAccountError('c:Visa', ctx())).toBe(undefined);
    expect(initialBalanceAccountError('Expenses:Food', ctx())).toBe(
      '“Expenses:Food” is neither an asset nor a liability account. Initial balances can only be entered for asset and liability accounts.',
    );
    expect(
      initialBalanceAccountError('Expenses:Food', ctx(['Expenses:Food'])),
    ).toBe(undefined);
  });
});

describe('initial balances', () => {
  const settings = settingsWithDefaults({});

  test('ledgerIsEmpty() is true without transactions', () => {
    expect(ledgerIsEmpty(parse('', settings))).toBe(true);
    expect(ledgerIsEmpty(parse('account Assets:Cash', settings))).toBe(true);
    expect(
      ledgerIsEmpty(
        parse('2026-01-01 A\n  Assets:Cash  $1\n  Income', settings),
      ),
    ).toBe(false);
  });

  test('isInitialBalancesTransaction() needs exactly one equity account', () => {
    const txs = parse(
      [
        '2026-01-01 Opening',
        '    Equity:Opening Balances    $-5.00',
        '    Assets:Cash',
        '',
        '2026-01-02 Coffee',
        '    Expenses:Coffee    $5.00',
        '    Assets:Cash',
        '',
        '2026-01-03 Two',
        '    Equity:A    $5.00',
        '    Equity:B',
      ].join('\n'),
      settings,
    );
    const [opening, coffee, two] = txs.transactions;
    expect(isInitialBalancesTransaction(opening, txs.accountType)).toBe(true);
    expect(isInitialBalancesTransaction(coffee, txs.accountType)).toBe(false);
    expect(isInitialBalancesTransaction(two, txs.accountType)).toBe(false);
  });

  test('equityLast() moves the equity line to the end', () => {
    expect(equityLast(['E', 'a', 'b'], (l) => l === 'E')).toEqual([
      'a',
      'b',
      'E',
    ]);
  });

  test('sumAmounts() counts empty and invalid fields as 0', () => {
    expect(sumAmounts(['3200.00', '', '-420.5', '-'])).toBe(2779.5);
  });
});

describe('account prefixes as accounts', () => {
  const prefixes = accountPrefixes(
    settingsWithDefaults({
      expenseAccountsPrefix: 'Ausgaben:',
      incomeAccountsPrefix: '',
    }),
  );

  test('prefixSuggestions() lists the prefixes that are set', () => {
    expect(prefixSuggestions(prefixes, ['asset', 'income', 'expense'])).toEqual(
      ['Assets', 'Ausgaben'],
    );
  });

  test('subcategoryHint() is for an account that is only a prefix', () => {
    expect(subcategoryHint('Ausgaben', prefixes)).toBe(
      '“Ausgaben” has no subcategory. Consider a more specific name, such as Ausgaben:Food.',
    );
    expect(subcategoryHint('Liabilities', prefixes)).toContain(
      'Liabilities:Credit Card',
    );
    expect(subcategoryHint('Ausgaben:Miete', prefixes)).toBe(undefined);
    expect(subcategoryHint('', prefixes)).toBe(undefined);
  });
});
