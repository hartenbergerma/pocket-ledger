import { makeTypeTree, sumAmounts } from '../src/account-list';
import { formatAmountDates } from '../src/date-utils';
import type { AccountType } from '../src/parser';
import * as moment from 'moment';

window.moment = moment;

// "Business" has accounts of several types, as they can be declared in the
// ledger file.
const types: Record<string, AccountType> = {
  'Assets:Checking': 'asset',
  'Assets:Savings': 'asset',
  'Business:Bank': 'asset',
  'Business:Sales': 'income',
  'Income:Salary': 'income',
};
const txCache = {
  aliases: new Map<string, string>(),
  accountType: (account: string): AccountType => types[account] ?? 'unknown',
};

describe('makeTypeTree()', () => {
  test('lists the accounts of one type only', () => {
    const tree = makeTypeTree(Object.keys(types), 'income', txCache);
    expect(tree.map(({ id }) => id)).toEqual(['Business', 'Income']);
    expect(tree[0].subRows?.map(({ id }) => id)).toEqual(['Business:Sales']);
    expect(makeTypeTree(Object.keys(types), 'equity', txCache)).toEqual([]);
  });
});

describe('sumAmounts()', () => {
  test('adds up the subaccounts of one type', () => {
    const amounts = new Map([
      ['Assets:Checking', 100],
      ['Assets:Savings', 50],
      ['Business:Bank', 30],
      ['Business:Sales', -70],
    ]);
    const assets = sumAmounts(amounts, 'asset', txCache);
    expect(assets.get('Assets')).toBe(150);
    expect(assets.get('Business')).toBe(30);
    expect(sumAmounts(amounts, 'income', txCache).get('Business')).toBe(-70);
  });
});

describe('formatAmountDates()', () => {
  const today = moment('2026-12-28T16:00');
  const dates = (start: string, end: string): string[] => {
    const { balance, change } = formatAmountDates(
      'custom',
      moment(start),
      moment(end),
      today,
    );
    return [balance, change];
  };

  test('names the time frame', () => {
    expect(
      formatAmountDates(
        'month',
        moment('2026-11-28'),
        moment('2026-12-28'),
        today,
      ),
    ).toEqual({ balance: 'Today', change: 'Last Month' });
  });

  test('names the days of a custom time frame', () => {
    expect(dates('2026-06-01', '2026-06-30')).toEqual([
      '30.06.26',
      '01.06.-30.06.26',
    ]);
    expect(dates('2026-12-01', '2026-12-28')).toEqual([
      'Today',
      '01.12.-28.12.26',
    ]);
  });

  test('ends today instead of in the future', () => {
    expect(dates('2026-12-01', '2027-01-31')).toEqual([
      'Today',
      '01.12.-28.12.26',
    ]);
    expect(dates('2027-01-01', '2027-01-31')).toEqual([
      'Today',
      '01.01.-31.01.27',
    ]);
  });
});
