import { openingBalancesAccount } from '../src/example-ledger';
import {
  AccountNameContext,
  accountNameError,
  accountPrefixes,
  accountToSave,
  correctPrefixCase,
  Direction,
  directionOf,
  formatAmountInput,
  initialBalanceAccountError,
  isInitialBalancesTransaction,
  ledgerIsEmpty,
  LineKind,
  linesBalance,
  nextEmptyField,
  normalizeAmountInput,
  openingBalancesFirst,
  otherDirection,
  prefixSuggestions,
  resolveAccount,
  signedAmount,
  subcategoryHint,
} from '../src/form-utils';
import { parse } from '../src/parser';
import { settingsWithDefaults } from '../src/settings';
import * as moment from 'moment';

window.moment = moment;

describe('directions', () => {
  test('a line switches between outgoing and incoming', () => {
    expect(otherDirection('out')).toBe('in');
    expect(otherDirection('in')).toBe('out');
  });

  test('a negative amount in the file is outgoing', () => {
    expect(directionOf(-5)).toBe('out');
    expect(directionOf(5)).toBe('in');
    expect(signedAmount('out', 5)).toBe(-5);
    expect(signedAmount('in', 5)).toBe(5);
  });
});

describe('linesBalance()', () => {
  const lines = (
    ...l: [Direction, string][]
  ): { dir: Direction; amount: string }[] =>
    l.map(([dir, amount]) => ({ dir, amount }));

  test('the one empty amount balances the others', () => {
    // The restaurant example: card and cash out, Anna's share in.
    expect(
      linesBalance(
        lines(['out', '50.00'], ['out', '5.00'], ['in', ''], ['in', '25.00']),
      ),
    ).toEqual({ state: 'balanced', fill: { index: 2, amount: 30 } });
    expect(linesBalance(lines(['out', ''], ['in', '12.50']))).toEqual({
      state: 'balanced',
      fill: { index: 0, amount: 12.5 },
    });
  });

  test('balanced when every amount is filled and they match', () => {
    expect(
      linesBalance(lines(['out', '68.40'], ['in', '52.10'], ['in', '16.30'])),
    ).toEqual({ state: 'balanced' });
  });

  test('says which side is larger, and by how much', () => {
    expect(linesBalance(lines(['out', '50.00'], ['in', '40.00']))).toEqual({
      state: 'unbalanced',
      more: 'out',
      diff: 10,
    });
    expect(linesBalance(lines(['out', '50.00'], ['in', '60.00']))).toEqual({
      state: 'unbalanced',
      more: 'in',
      diff: 10,
    });
    // The empty line cannot balance a larger side of its own direction.
    expect(
      linesBalance(lines(['out', '50.00'], ['in', ''], ['in', '60.00'])),
    ).toEqual({ state: 'unbalanced', more: 'in', diff: 10 });
  });

  test('a minus counts for the other direction', () => {
    expect(linesBalance(lines(['in', '-20.00'], ['in', '20.00']))).toEqual({
      state: 'balanced',
    });
  });

  test('is open with two or more empty amounts', () => {
    expect(linesBalance(lines(['out', ''], ['in', '']))).toEqual({
      state: 'open',
    });
    expect(
      linesBalance(lines(['out', '5.00'], ['in', ''], ['in', ''])),
    ).toEqual({ state: 'open' });
  });

  test('avoids floating point noise', () => {
    expect(
      linesBalance(lines(['out', '0.3'], ['in', '0.1'], ['in', '0.2'])).state,
    ).toBe('balanced');
  });

  test('is invalid with an amount that is not a number', () => {
    expect(linesBalance(lines(['out', 'abc'], ['in', ''])).state).toBe(
      'invalid',
    );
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
    expect(correctPrefixCase('equity:Draws', prefixes)).toBe('Equity:Draws');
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

  test('accountNameError() accepts accounts with a type', () => {
    expect(accountNameError('Expenses:Pets', 'in', ctx())).toBe(undefined);
    expect(accountNameError('expenses:Pets', 'in', ctx())).toBe(undefined);
    // An alias, a declared type and equity.
    expect(accountNameError('c:Visa', 'out', ctx())).toBe(undefined);
    expect(accountNameError('Ausgaben:Miete', 'in', ctx())).toBe(undefined);
    expect(accountNameError('Equity:Adjustments', 'out', ctx())).toBe(
      undefined,
    );
  });

  test('accountNameError() refuses an account without a type, even one in the file', () => {
    expect(accountNameError('Brot', 'in', ctx())).toContain(
      'does not match any of the account prefixes',
    );
    expect(accountNameError('Kasse', 'out', ctx(['Kasse']))).toContain(
      'does not match any of the account prefixes',
    );
  });

  test('accountNameError() refuses a new account without a prefix', () => {
    expect(accountNameError('Food', 'in', ctx())).toBe(
      '“Food” does not match any of the account prefixes set in the settings. Start the name with one of them, for example Expenses:Food.',
    );
  });

  test('the example follows the direction of the line', () => {
    const example = (kind: LineKind): string | undefined =>
      accountNameError('X', kind, ctx())?.match(/for example (.*)\.$/)?.[1];
    expect(example('out')).toBe('Assets:X');
    expect(example('in')).toBe('Expenses:X');
    expect(example('initial-balances')).toBe('Assets:X');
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

  test('isInitialBalancesTransaction() needs exactly one line on the opening balances account', () => {
    const txs = parse(
      [
        'alias start=Equity:Opening Balances',
        '',
        '2026-01-01 Opening',
        '    Equity:Opening Balances    $-5.00',
        '    Assets:Cash',
        '',
        '2026-01-02 Coffee',
        '    Expenses:Coffee    $5.00',
        '    Assets:Cash',
        '',
        '2026-01-03 Withdrawal',
        '    Equity:Draws    $5.00',
        '    Assets:Cash',
        '',
        '2026-01-04 Opening by alias',
        '    start    $-5.00',
        '    Assets:Savings',
        '',
        '2026-01-05 Twice',
        '    Equity:Opening Balances    $5.00',
        '    Equity:Opening Balances',
      ].join('\n'),
      settings,
    );
    expect(txs.parsingErrors).toEqual([]);
    expect(
      txs.transactions.map((tx) =>
        isInitialBalancesTransaction(tx, openingBalancesAccount(settings)),
      ),
    ).toEqual([true, false, false, true, false]);
  });

  test('openingBalancesFirst() moves the opening balances line to the front', () => {
    expect(openingBalancesFirst(['a', 'b', 'E'], (l) => l === 'E')).toEqual([
      'E',
      'a',
      'b',
    ]);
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
    expect(subcategoryHint('Equity', prefixes)).toContain('Equity:Withdrawals');
    expect(subcategoryHint('Ausgaben:Miete', prefixes)).toBe(undefined);
    expect(subcategoryHint('', prefixes)).toBe(undefined);
  });
});

describe('nextEmptyField', () => {
  const line = (
    account: string,
    amount: string,
  ): { account: string; amount: string } => ({ account, amount });

  test('starts with the first empty field', () => {
    expect(nextEmptyField([line('', ''), line('', '')], null, {})).toEqual({
      line: 0,
      field: 'account',
    });
  });

  test('goes to the first amount once the accounts are filled in', () => {
    const lines = [line('Assets:Checking', ''), line('Expenses:Food', '')];
    expect(nextEmptyField(lines, null, {})).toEqual({
      line: 0,
      field: 'amount',
    });
  });

  test('skips the amount the form fills in, then has none left', () => {
    const lines = [line('Assets:Checking', '64.20'), line('Expenses:Food', '')];
    expect(nextEmptyField(lines, { line: 0, field: 'amount' }, {})).toBeNull();
    expect(
      nextEmptyField(
        lines,
        { line: 0, field: 'amount' },
        {
          amountsRequired: true,
        },
      ),
    ).toEqual({ line: 1, field: 'amount' });
  });

  test('moves on from a field, skipping filled and fixed ones', () => {
    const lines = [
      line('Equity:Opening', ''),
      line('Assets:Checking', '100'),
      line('', ''),
    ];
    expect(
      nextEmptyField(lines, null, {
        fixed: (i) => i === 0,
        amountsRequired: true,
      }),
    ).toEqual({ line: 2, field: 'account' });
    expect(
      nextEmptyField(
        lines,
        { line: 2, field: 'account' },
        {
          amountsRequired: true,
        },
      ),
    ).toEqual({ line: 2, field: 'amount' });
  });
});
