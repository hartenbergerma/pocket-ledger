import {
  prefixError,
  PrefixType,
  renameAccountPrefix,
  renameIsSafe,
  renamePreview,
} from '../src/account-prefix';
import { exampleLedger } from '../src/example-ledger';
import { accountPrefixes, tidyPrefix } from '../src/form-utils';
import { parse } from '../src/parser';
import { settingsWithDefaults } from '../src/settings';
import * as moment from 'moment';

window.moment = moment;

const settings = settingsWithDefaults({});

const rename = (contents: string, from: string, to: string): string =>
  renameAccountPrefix(contents, from, to).contents;

describe('renameAccountPrefix()', () => {
  // Every place that names an account, and many that only look like one.
  const ledger = (prefix: string): string =>
    [
      '; Assets:Checking is my main account',
      'alias a=Assets'.replace('Assets', prefix),
      `alias b = ${prefix}:Bank`,
      'alias AssetsOld=Expenses:Assets',
      `account ${prefix}  ; type: A, not Assets:Other`,
      `account ${prefix}:Checking`,
      'account AssetsOther  ; type: A',
      'payee Assets:Checking',
      '',
      '2026-01-01 Assets:Checking    ; from Assets:Checking #Assets',
      '    ; Assets:Checking in a comment',
      `    ${prefix}:Checking    $-10.00  ; Assets:Checking memo`,
      `\t* ${prefix}:Cash\t$-2.00`,
      `    ! ${prefix}    $-3.00`,
      '    AssetsOther:Cash    $-1.00',
      '    Assets Old    $-1.00',
      '    a:Savings    $-1.00',
      '    Expenses:Assets:Food',
      '',
      '~ every 1st day of month    Assets    ; recur:abc next:2027-01-01 int:1 unit:month dom:1 workday:no',
      `    ${prefix}:Checking    $-5.00`,
      `    ${prefix}`,
      '',
      'Some text',
      '    Assets:Checking outside of a transaction',
    ].join('\n');

  test('changes the prefix of accounts and nothing else', () => {
    expect(renameAccountPrefix(ledger('Assets'), 'Assets', 'Vermögen')).toEqual(
      { contents: ledger('Vermögen'), count: 9 },
    );
  });

  test('renaming there and back returns the original', () => {
    const there = rename(ledger('Assets'), 'Assets', 'Vermögen');
    expect(rename(there, 'Vermögen', 'Assets')).toBe(ledger('Assets'));
  });

  test('keeps Windows line endings and virtual postings', () => {
    expect(
      rename(
        '2026-01-01 Shop\r\n    (Assets:Cash)    $1.00\r\n    Assets\r\n',
        'Assets',
        'Konto',
      ),
    ).toBe('2026-01-01 Shop\r\n    (Konto:Cash)    $1.00\r\n    Konto\r\n');
  });

  test('leaves accounts alone that an alias turns into others', () => {
    const contents = [
      'alias Assets=Expenses:Things',
      '',
      '2026-01-01 Shop',
      '    Assets:Chair    $1.00',
      '    Liabilities:Card',
    ].join('\n');
    expect(renameAccountPrefix(contents, 'Assets', 'Konto')).toEqual({
      contents,
      count: 0,
    });
  });

  test('works with a prefix of several parts and with capitals', () => {
    const tx = (a: string, b: string): string =>
      `2026-01-01 Shop\n    ${a}    $1.00\n    ${b}`;
    expect(
      rename(tx('My:Assets:Cash', 'My:Money'), 'My:Assets', 'Assets'),
    ).toBe(tx('Assets:Cash', 'My:Money'));
    expect(rename(tx('assets:Cash', 'Assets:B'), 'assets', 'Assets')).toBe(
      tx('Assets:Cash', 'Assets:B'),
    );
    // Accounts that already have the new, longer prefix keep it.
    expect(
      rename(tx('Assets:Cash', 'Assets:Bank:X'), 'Assets', 'Assets:Bank'),
    ).toBe(tx('Assets:Bank:Cash', 'Assets:Bank:X'));
  });

  test('the example ledger keeps its balances and types', () => {
    const before = exampleLedger(settings, moment('2026-12-19'));
    const after = rename(before, 'Assets', 'Vermögen');
    const renamed = { ...settings, assetAccountsPrefix: 'Vermögen' };
    const txCache = parse(after, renamed);
    expect(after).not.toMatch(/^ +Assets/m);
    expect(txCache.accounts.map(txCache.accountType)).not.toContain('unknown');
    expect(renameIsSafe(before, after, 'Assets', 'Vermögen', renamed)).toBe(
      true,
    );
  });
});

describe('renamePreview()', () => {
  const contents = [
    '2026-01-01 Shop',
    '    Assets:Bank:Checking    $1.00',
    '    Assets:Cash    $1.00',
    '    Vermögen:Cash',
  ].join('\n');

  test('counts the lines and tells whether accounts are merged', () => {
    expect(renamePreview(contents, 'Assets', 'Vermögen')).toEqual({
      count: 2,
      merges: true,
    });
    expect(renamePreview(contents, 'Assets', 'Konto')).toEqual({
      count: 2,
      merges: false,
    });
    expect(renamePreview(contents, 'Liabilities', 'Konto').count).toBe(0);
    expect(renamePreview(contents, '', 'Konto').count).toBe(0);
  });

  test('does not count the renamed accounts themselves as merged', () => {
    const only = '2026-01-01 Shop\n    My:Assets:Cash    $1.00\n    My:Assets';
    expect(renamePreview(only, 'My:Assets', 'My').merges).toBe(false);
    expect(renamePreview(contents, 'Assets:Bank', 'Assets').merges).toBe(true);
  });
});

describe('renameIsSafe()', () => {
  const before = [
    '2026-01-01 Shop',
    '    Assets:Cash    $1.00',
    '    Income:Salary',
    '',
    '~ every 1st day of month    Rent    ; recur:abc next:2027-01-01 int:1 unit:month dom:1 workday:no',
    '    Assets:Cash    $-5.00',
    '    Expenses:Food',
  ].join('\n');
  const after = rename(before, 'Assets', 'Konto');
  const safe = (result: string): boolean =>
    renameIsSafe(before, result, 'Assets', 'Konto', settings);

  test('accepts the renamed file', () => {
    const txCache = parse(before, settings);
    expect(txCache.parsingErrors).toEqual([]);
    expect(txCache.recurringTransactions).toHaveLength(1);
    expect(safe(after)).toBe(true);
  });

  test('rejects a file that reads differently', () => {
    expect(safe(before)).toBe(false);
    expect(safe(after.replace('Income', 'Konto'))).toBe(false);
    expect(safe(after.replace('$1.00', '$2.00'))).toBe(false);
    // In the schedule only.
    expect(safe(after.replace('Konto:Cash    $-5', 'Assets:Cash    $-5'))).toBe(
      false,
    );
    expect(safe(after.replace('    Income:Salary', 'Income'))).toBe(false);
  });
});

describe('prefixError()', () => {
  const error = (
    type: PrefixType,
    prefix: string,
    aliases: [string, string][] = [],
  ): string | undefined =>
    prefixError(type, prefix, accountPrefixes(settings), new Map(aliases));

  test('accepts names the ledger can hold', () => {
    ['Vermögen', 'My Assets', 'Assets:Bank', 'assets', 'Активы'].forEach((p) =>
      expect(error('asset', p)).toBe(undefined),
    );
  });

  test('asks for a prefix when it is empty, for every type', () => {
    (['asset', 'liability', 'income', 'expense', 'equity'] as const).forEach(
      (type) =>
        expect(error(type, '')).toBe(`Enter the ${type} account prefix.`),
    );
  });

  test('refuses what cannot be read back as an account name', () => {
    [
      'My-Assets',
      'A;B',
      'A#B',
      'A|B',
      'A=B',
      '$Assets',
      '1st',
      '!A',
      '(A',
      'A  B',
      'A\tB',
      ':A',
      'A::B',
    ].forEach((p) =>
      expect(error('asset', p)).toBe(`“${p}” cannot be used in account names.`),
    );
  });

  test('refuses an alias', () => {
    expect(error('asset', 'a', [['a', 'Assets']])).toBe(
      '“a” is an alias in the ledger file. Enter the full name.',
    );
  });

  test('refuses a prefix that overlaps with another type’s', () => {
    expect(error('asset', 'Expenses')).toBe(
      '“Expenses” overlaps with “Expenses”, the expense account prefix.',
    );
    expect(error('asset', 'Income:Bank')).toContain('the income account');
    expect(
      prefixError(
        'asset',
        'My',
        { ...accountPrefixes(settings), equity: 'My:Equity' },
        new Map(),
      ),
    ).toContain('the equity account prefix');
    expect(error('asset', 'ExpensesOther')).toBe(undefined);
  });
});

test('tidyPrefix() trims a prefix and drops a trailing colon', () => {
  expect(tidyPrefix(' Assets: ')).toBe('Assets');
  expect(tidyPrefix(' : ')).toBe('');
});
