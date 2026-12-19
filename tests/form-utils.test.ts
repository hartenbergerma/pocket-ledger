import {
  accountsKind,
  formatAmountInput,
  kindExplanation,
  nextKind,
  normalizeAmountInput,
  splitBalance,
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
    expect(accountsKind(['Expenses:Food', 'Assets:Checking'], accountType)).toBe(
      'expense',
    );
    expect(accountsKind(['Assets:Checking', 'Income:Salary'], accountType)).toBe(
      'income',
    );
    expect(accountsKind(['Assets:Savings', 'Assets:Checking'], accountType)).toBe(
      'transfer',
    );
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
      kindExplanation(['Assets:Checking', 'Income:Salary'], 'income', accountType),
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
