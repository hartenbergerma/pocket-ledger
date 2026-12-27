import { EnhancedExpenseLine, EnhancedTransaction, parse } from '../src/parser';
import {
  advanceSchedule,
  averageMonthlyRecurringTotals,
  effectiveDueDate,
  firstOccurrenceOnOrAfter,
  formatPeriodExpression,
  formatRecurringTransaction,
  insertRecurringTransaction,
  isDue,
  isRecurringBlock,
  isRecurringInstance,
  lastInstanceDate,
  materializeTransaction,
  monthlyOccurrenceRate,
  nextNominalDate,
  previousOccurrenceBefore,
  RecurringTransaction,
  rescheduleNextDate,
  SchedulePattern,
  schedulePatternChanged,
} from '../src/recurring';
import { settingsWithDefaults } from '../src/settings';
import { formatTransaction } from '../src/transaction-utils';
import * as moment from 'moment';

window.moment = moment;

const defaultAccountType = parse('', settingsWithDefaults({})).accountType;

const line = (
  account: string,
  amount: number,
  currency?: string,
): EnhancedExpenseLine => ({
  account,
  dealiasedAccount: account,
  amount,
  currency,
  reconcile: '',
});

const monthlyRent: RecurringTransaction = {
  id: 'abc123',
  intervalCount: 1,
  unit: 'month',
  dayOfMonth: 15,
  nextDate: '2026-07-15',
  adjustToWorkday: true,
  payee: 'Rent',
  comment: 'monthly rent #housing',
  expenselines: [
    line('Expenses:Rent', 1500, '$'),
    line('Assets:Checking', -1500, '$'),
  ],
};

describe('period expressions', () => {
  test('formats monthly schedules as hledger period expressions', () => {
    expect(formatPeriodExpression(monthlyRent)).toBe('every 15th day of month');
    expect(formatPeriodExpression({ ...monthlyRent, dayOfMonth: 1 })).toBe(
      'every 1st day of month',
    );
    expect(formatPeriodExpression({ ...monthlyRent, intervalCount: 2 })).toBe(
      'every 2 months',
    );
  });

  test('formats weekly schedules as hledger period expressions', () => {
    const weekly: RecurringTransaction = {
      ...monthlyRent,
      unit: 'week',
      weekday: 1,
      dayOfMonth: undefined,
    };
    expect(formatPeriodExpression({ ...weekly, intervalCount: 1 })).toBe(
      'every monday',
    );
    expect(formatPeriodExpression({ ...weekly, intervalCount: 2 })).toBe(
      'every 2 weeks',
    );
  });
});

describe('schedule math', () => {
  test('firstOccurrenceOnOrAfter for monthly', () => {
    const period = { intervalCount: 1, unit: 'month' as const, dayOfMonth: 15 };
    expect(firstOccurrenceOnOrAfter('2026-06-10', period)).toBe('2026-06-15');
    expect(firstOccurrenceOnOrAfter('2026-06-16', period)).toBe('2026-07-15');
  });

  test('firstOccurrenceOnOrAfter for weekly', () => {
    const period = { intervalCount: 2, unit: 'week' as const, weekday: 1 };
    // 2026-06-16 is a Tuesday; the next Monday is 2026-06-22.
    expect(firstOccurrenceOnOrAfter('2026-06-16', period)).toBe('2026-06-22');
  });

  test('nextNominalDate advances months and clamps the day', () => {
    const jan31: RecurringTransaction = {
      ...monthlyRent,
      dayOfMonth: 31,
      nextDate: '2026-01-31',
    };
    expect(nextNominalDate(jan31)).toBe('2026-02-28');
    // Advancing again should recover the 31st, not drift to the 28th.
    expect(nextNominalDate({ ...jan31, nextDate: '2026-02-28' })).toBe(
      '2026-03-31',
    );
  });

  test('nextNominalDate advances by whole weeks', () => {
    const weekly: RecurringTransaction = {
      ...monthlyRent,
      unit: 'week',
      intervalCount: 2,
      weekday: 1,
      dayOfMonth: undefined,
      nextDate: '2026-06-22',
    };
    expect(nextNominalDate(weekly)).toBe('2026-07-06');
  });

  test('nextNominalDate resumes on the weekly anchor after an off-schedule date', () => {
    // "Every week on Thursday" whose next date was moved to a Monday: the
    // following occurrence returns to Thursday rather than staying on Monday.
    const weekly: RecurringTransaction = {
      ...monthlyRent,
      unit: 'week',
      intervalCount: 1,
      weekday: 4, // Thursday
      dayOfMonth: undefined,
      nextDate: '2026-06-22', // a Monday
    };
    expect(nextNominalDate(weekly)).toBe('2026-06-25');
  });

  test('nextNominalDate resumes on the monthly anchor after an off-schedule date', () => {
    // Monthly on the 15th whose next date was moved earlier, to the 3rd: the
    // following occurrence returns to the 15th of the same month.
    const monthly: RecurringTransaction = {
      ...monthlyRent,
      nextDate: '2026-07-03',
    };
    expect(nextNominalDate(monthly)).toBe('2026-07-15');
  });

  test('schedulePatternChanged detects pattern-affecting edits', () => {
    // Same pattern, only the next date differs: not a pattern change.
    expect(
      schedulePatternChanged(monthlyRent, {
        intervalCount: 1,
        unit: 'month',
        dayOfMonth: 15,
      }),
    ).toBe(false);
    // Moving the day of the month is a pattern change.
    expect(
      schedulePatternChanged(monthlyRent, {
        intervalCount: 1,
        unit: 'month',
        dayOfMonth: 20,
      }),
    ).toBe(true);
    // Changing the interval is a pattern change.
    expect(
      schedulePatternChanged(monthlyRent, {
        intervalCount: 2,
        unit: 'month',
        dayOfMonth: 15,
      }),
    ).toBe(true);
    // Switching units is a pattern change; the weekday anchor is then compared.
    expect(
      schedulePatternChanged(monthlyRent, {
        intervalCount: 1,
        unit: 'week',
        weekday: 1,
      }),
    ).toBe(true);
    const weekly: RecurringTransaction = {
      ...monthlyRent,
      unit: 'week',
      weekday: 1,
      dayOfMonth: undefined,
    };
    expect(
      schedulePatternChanged(weekly, {
        intervalCount: 1,
        unit: 'week',
        weekday: 1,
      }),
    ).toBe(false);
    expect(
      schedulePatternChanged(weekly, {
        intervalCount: 1,
        unit: 'week',
        weekday: 4,
      }),
    ).toBe(true);
  });

  test('previousOccurrenceBefore for monthly and weekly', () => {
    const dom = (d: number): SchedulePattern => ({
      intervalCount: 1,
      unit: 'month',
      dayOfMonth: d,
    });
    expect(previousOccurrenceBefore('2026-07-15', dom(10))).toBe('2026-07-10');
    expect(previousOccurrenceBefore('2026-07-15', dom(15))).toBe('2026-06-15');
    expect(previousOccurrenceBefore('2026-07-15', dom(20))).toBe('2026-06-20');
    // The day is clamped to the length of the previous month.
    expect(previousOccurrenceBefore('2026-03-15', dom(31))).toBe('2026-02-28');
    // 2026-06-16 is a Tuesday.
    const week = (wd: number): SchedulePattern => ({
      intervalCount: 1,
      unit: 'week',
      weekday: wd,
    });
    expect(previousOccurrenceBefore('2026-06-16', week(1))).toBe('2026-06-15');
    expect(previousOccurrenceBefore('2026-06-16', week(2))).toBe('2026-06-09');
  });
});

describe('rescheduleNextDate', () => {
  const dom = (d: number): SchedulePattern => ({
    intervalCount: 1,
    unit: 'month',
    dayOfMonth: d,
  });

  test('switching the day back and forth returns to the original date', () => {
    // Last booked 2026-12-01, next due 2027-01-01, today 2026-12-13.
    const opts = { todayISO: '2026-12-13', lastInstanceISO: '2026-12-01' };
    const onSecond = rescheduleNextDate('2027-01-01', dom(2), opts);
    expect(onSecond).toBe('2027-01-02');
    expect(rescheduleNextDate(onSecond, dom(1), opts)).toBe('2027-01-01');
  });

  test('moves to the nearest occurrence, earlier or later', () => {
    const opts = { todayISO: '2026-07-01' };
    expect(rescheduleNextDate('2026-07-15', dom(10), opts)).toBe('2026-07-10');
    expect(rescheduleNextDate('2026-07-15', dom(20), opts)).toBe('2026-07-20');
  });

  test('works without any booked transaction', () => {
    // Created on 2026-12-13 with the first occurrence on 2027-01-01.
    const opts = { todayISO: '2026-12-13' };
    expect(rescheduleNextDate('2027-01-01', dom(20), opts)).toBe('2026-12-20');
    expect(rescheduleNextDate('2027-01-01', dom(10), opts)).toBe('2027-01-10');
  });

  test('never moves an upcoming occurrence into the past', () => {
    // The nearest 10th (07-10) has already passed, so the next one is used.
    const opts = { todayISO: '2026-07-13' };
    expect(rescheduleNextDate('2026-07-15', dom(10), opts)).toBe('2026-08-10');
  });

  test('an overdue occurrence may stay overdue', () => {
    // Due 2026-12-01 but not booked yet; today is 2026-12-13.
    const opts = { todayISO: '2026-12-13', lastInstanceISO: '2026-11-01' };
    expect(rescheduleNextDate('2026-12-01', dom(2), opts)).toBe('2026-12-02');
  });

  test('stays after the last booked transaction', () => {
    // An occurrence was already booked on 07-12, so 07-10 is not offered.
    const opts = { todayISO: '2026-07-01', lastInstanceISO: '2026-07-12' };
    expect(rescheduleNextDate('2026-07-15', dom(10), opts)).toBe('2026-08-10');
  });

  test('keeps a skipped occurrence skipped', () => {
    // January was skipped, so the next date is already 2027-02-01.
    const opts = { todayISO: '2026-12-13', lastInstanceISO: '2026-12-01' };
    expect(rescheduleNextDate('2027-02-01', dom(2), opts)).toBe('2027-02-02');
  });

  test('clamps the day to the month length', () => {
    const opts = { todayISO: '2026-02-01' };
    expect(rescheduleNextDate('2026-02-27', dom(31), opts)).toBe('2026-02-28');
  });

  test('weekly schedules move to the nearest weekday', () => {
    const week = (wd: number): SchedulePattern => ({
      intervalCount: 1,
      unit: 'week',
      weekday: wd,
    });
    const opts = { todayISO: '2026-06-01' };
    // 2026-06-15 is a Monday.
    expect(rescheduleNextDate('2026-06-15', week(0), opts)).toBe('2026-06-14');
    expect(rescheduleNextDate('2026-06-15', week(2), opts)).toBe('2026-06-16');
    expect(rescheduleNextDate('2026-06-15', week(5), opts)).toBe('2026-06-12');
  });

  test('an unchanged anchor keeps the date', () => {
    const opts = { todayISO: '2026-07-01', lastInstanceISO: '2026-06-15' };
    expect(rescheduleNextDate('2026-07-15', dom(15), opts)).toBe('2026-07-15');
    expect(
      rescheduleNextDate(
        '2026-07-15',
        { intervalCount: 2, unit: 'month', dayOfMonth: 15 },
        opts,
      ),
    ).toBe('2026-07-15');
  });
});

describe('lastInstanceDate', () => {
  const at = (
    date: string,
    firstLine: number,
    id = monthlyRent.id,
  ): EnhancedTransaction => {
    const tx = materializeTransaction({ ...monthlyRent, id }, date);
    return { ...tx, block: { ...tx.block, firstLine } };
  };

  test('returns the latest booked date of the schedule', () => {
    const txs = [
      at('2026-05-15', 1),
      at('2026/06/15', 5),
      at('2026-09-01', 9, 'other'),
    ];
    expect(lastInstanceDate(txs, monthlyRent.id)).toBe('2026-06-15');
    expect(lastInstanceDate(txs, 'missing')).toBeUndefined();
  });

  test('skips the excluded transaction', () => {
    const txs = [at('2026-05-15', 1), at('2026-06-15', 5)];
    expect(lastInstanceDate(txs, monthlyRent.id, txs[1])).toBe('2026-05-15');
    // Also matched by its position in the file when it is a copy.
    expect(
      lastInstanceDate(txs, monthlyRent.id, {
        ...txs[1],
        block: { ...txs[1].block },
      }),
    ).toBe('2026-05-15');
  });
});

describe('schedule math (continued)', () => {
  test('advanceSchedule returns a copy with the next date', () => {
    const advanced = advanceSchedule(monthlyRent);
    expect(advanced.nextDate).toBe('2026-08-15');
    expect(monthlyRent.nextDate).toBe('2026-07-15'); // unchanged
  });
});

describe('monthly averaging', () => {
  const weeklyRent: RecurringTransaction = {
    ...monthlyRent,
    unit: 'week',
    weekday: 1,
    dayOfMonth: undefined,
  };

  test('monthlyOccurrenceRate weights schedules onto a monthly figure', () => {
    // Monthly on the 15th → once a month.
    expect(monthlyOccurrenceRate(monthlyRent)).toBe(1);
    // Every 4 months → a quarter of a month.
    expect(monthlyOccurrenceRate({ ...monthlyRent, intervalCount: 4 })).toBe(
      0.25,
    );
    // Weekly → 365.25 / 7 / 12 ≈ 4.348 per month.
    expect(monthlyOccurrenceRate(weeklyRent)).toBeCloseTo(4.348, 3);
    // Bi-weekly → half of that ≈ 2.174 per month.
    expect(
      monthlyOccurrenceRate({ ...weeklyRent, intervalCount: 2 }),
    ).toBeCloseTo(2.174, 3);
  });

  // Monthly salary income: posts to an Income account.
  const monthlySalary: RecurringTransaction = {
    ...monthlyRent,
    id: 'salary',
    payee: 'Salary',
    expenselines: [
      line('Assets:Checking', 3000, '$'),
      line('Income:Salary', -3000, '$'),
    ],
  };

  test('averageMonthlyRecurringTotals splits expenses and income by prefix', () => {
    // Rent (monthly, 1500 expense) plus an every-4-months 400 expense →
    // 1500 + 400 * 0.25 = 1600 expenses; salary → 3000 income.
    const quarterly: RecurringTransaction = {
      ...monthlyRent,
      id: 'quart',
      intervalCount: 4,
      expenselines: [
        line('Expenses:Insurance', 400, '$'),
        line('Assets:Checking', -400, '$'),
      ],
    };
    const totals = averageMonthlyRecurringTotals(
      [monthlyRent, quarterly, monthlySalary],
      defaultAccountType,
    );
    expect(totals.expenses).toBeCloseTo(1600);
    expect(totals.income).toBeCloseTo(3000);
  });

  test('averageMonthlyRecurringTotals ignores schedules past their end date', () => {
    const ended: RecurringTransaction = {
      ...monthlyRent,
      id: 'ended',
      nextDate: '2026-07-15',
      endDate: '2026-06-01',
    };
    const totals = averageMonthlyRecurringTotals([ended], defaultAccountType);
    expect(totals).toEqual({ expenses: 0, income: 0 });
  });

  test('averageMonthlyRecurringTotals counts declared account types', () => {
    const rent: RecurringTransaction = {
      ...monthlyRent,
      expenselines: [
        line('Ausgaben:Miete', 1500, '$'),
        line('Vermögen:Bank', -1500, '$'),
      ],
    };
    const accountType = parse(
      'account Ausgaben ; type: X\naccount Vermögen ; type: A',
      settingsWithDefaults({}),
    ).accountType;
    expect(averageMonthlyRecurringTotals([rent], accountType)).toEqual({
      expenses: 1500,
      income: 0,
    });
  });

  test('averageMonthlyRecurringTotals excludes transfers between assets', () => {
    const transfer: RecurringTransaction = {
      ...monthlyRent,
      id: 'transfer',
      expenselines: [
        line('Assets:Savings', 500, '$'),
        line('Assets:Checking', -500, '$'),
      ],
    };
    const totals = averageMonthlyRecurringTotals(
      [transfer],
      defaultAccountType,
    );
    expect(totals).toEqual({ expenses: 0, income: 0 });
  });
});

describe('due dates', () => {
  test('effectiveDueDate moves onto the next working day when enabled', () => {
    // 2026-07-04 is a Saturday; with adjustment the due date is Monday.
    const rt = { ...monthlyRent, nextDate: '2026-07-04' };
    expect(effectiveDueDate(rt, '')).toBe('2026-07-06');
    expect(effectiveDueDate({ ...rt, adjustToWorkday: false }, '')).toBe(
      '2026-07-04',
    );
  });

  test('isDue compares the effective date against today', () => {
    expect(
      isDue({ ...monthlyRent, nextDate: '2026-06-01' }, '2026-06-16', ''),
    ).toBe(true);
    expect(
      isDue({ ...monthlyRent, nextDate: '2026-12-01' }, '2026-06-16', ''),
    ).toBe(false);
  });

  test('isDue respects the end date', () => {
    const rt = {
      ...monthlyRent,
      nextDate: '2026-06-01',
      endDate: '2026-05-01',
    };
    expect(isDue(rt, '2026-06-16', '')).toBe(false);
  });
});

describe('materializeTransaction', () => {
  test('creates a transaction marked as a recurring instance', () => {
    const rt = { ...monthlyRent, nextDate: '2026-07-04' };
    // The caller passes the date; here the working-day-adjusted due date.
    const tx = materializeTransaction(rt, effectiveDueDate(rt, ''));
    expect(tx.value.payee).toBe('Rent');
    expect(tx.value.date).toBe('2026-07-06'); // adjusted to Monday
    // The recurring marker is stored as a tag alongside the user's tags.
    expect(tx.value.comment).toBe('monthly rent #housing #recurring-abc123');
    expect(isRecurringInstance(tx)).toBe(true);
  });

  test('uses the provided date verbatim', () => {
    expect(materializeTransaction(monthlyRent, '2026-09-15').value.date).toBe(
      '2026-09-15',
    );
  });
});

describe('isRecurringBlock', () => {
  test('detects blocks that begin with ~', () => {
    expect(isRecurringBlock(formatRecurringTransaction(monthlyRent, '$'))).toBe(
      true,
    );
    expect(
      isRecurringBlock('2025/08/22 Edeka\n  Expenses:Food    $2.79\n  Assets'),
    ).toBe(false);
  });
});

describe('parsing recurring transactions from a file', () => {
  const settings = settingsWithDefaults({});

  test('parses a recurring transaction and round-trips its fields', () => {
    const file = [
      '# recurring transactions',
      '',
      formatRecurringTransaction(monthlyRent, '$'),
      '',
      '2026/06/01 Groceries',
      '  Expenses:Food    $20.00',
      '  Assets:Checking',
    ].join('\n');

    const cache = parse(file, settings);
    expect(cache.parsingErrors).toEqual([]);
    expect(cache.recurringTransactions).toHaveLength(1);
    expect(cache.transactions).toHaveLength(1);
    expect(cache.transactions[0].value.payee).toBe('Groceries');

    const rt = cache.recurringTransactions[0];
    expect(rt.id).toBe('abc123');
    expect(rt.payee).toBe('Rent');
    expect(rt.comment).toBe('monthly rent #housing');
    expect(rt.unit).toBe('month');
    expect(rt.dayOfMonth).toBe(15);
    expect(rt.nextDate).toBe('2026-07-15');
    expect(rt.adjustToWorkday).toBe(true);
    expect(rt.block).toBeDefined();

    const amounts = rt.expenselines
      .filter((l): l is EnhancedExpenseLine => 'account' in l)
      .map((l) => l.amount);
    expect(amounts).toEqual([1500, -1500]);
  });

  test.each([
    ['the first', '    Assets:Checking\n    Expenses:Rent    $1500.00'],
    ['the last', '    Assets:Checking    $-1500.00\n    Expenses:Rent'],
    ['no', '    Assets:Checking    $-1500.00\n    Expenses:Rent    $1500.00'],
  ])('keeps the order of the lines and %s amount empty', (_name, postings) => {
    const header = formatRecurringTransaction(monthlyRent, '$').split('\n')[0];
    const file = `${header}\n${postings}`;
    const rt = parse(file, settings).recurringTransactions[0];
    expect(formatRecurringTransaction(rt, '$')).toBe(file);
    // A transaction made from the schedule is written the same way.
    const tx = formatTransaction(materializeTransaction(rt, '2026-07-15'), '$');
    expect(tx.split('\n').slice(2).join('\n')).toBe(postings);
  });

  test('parses recurring transactions placed anywhere in the file', () => {
    // The recurring transaction appears after the regular ones, with no
    // managed section, as hledger allows.
    const file = [
      '2026/06/01 Groceries',
      '  Expenses:Food    $20.00',
      '  Assets:Checking',
      '',
      formatRecurringTransaction(monthlyRent, '$'),
    ].join('\n');

    const cache = parse(file, settings);
    expect(cache.parsingErrors).toEqual([]);
    expect(cache.transactions).toHaveLength(1);
    expect(cache.recurringTransactions).toHaveLength(1);
  });

  test('parses a recurring transaction without a user comment', () => {
    const rt = { ...monthlyRent, comment: undefined };
    const file = formatRecurringTransaction(rt, '$');
    const cache = parse(file, settings);
    expect(cache.recurringTransactions[0].comment).toBeUndefined();
    expect(cache.recurringTransactions[0].payee).toBe('Rent');
  });

  test('emits a valid hledger period expression and round-trips via metadata', () => {
    // "every 2 weeks on thursday" has no single hledger period expression, so
    // the period expression only carries the interval while the weekday survives
    // in the metadata comment and is recovered on parse.
    const weekly: RecurringTransaction = {
      ...monthlyRent,
      unit: 'week',
      intervalCount: 2,
      weekday: 4,
      dayOfMonth: undefined,
      nextDate: '2026-07-02',
    };
    const file = formatRecurringTransaction(weekly, '$');
    expect(file).toContain('~ every 2 weeks ');

    const cache = parse(file, settings);
    expect(cache.parsingErrors).toEqual([]);
    const rt = cache.recurringTransactions[0];
    expect(rt.unit).toBe('week');
    expect(rt.intervalCount).toBe(2);
    expect(rt.weekday).toBe(4);
    expect(rt.nextDate).toBe('2026-07-02');
  });
});

describe('insertRecurringTransaction', () => {
  const settings = settingsWithDefaults({});
  const rtText = formatRecurringTransaction(monthlyRent, '$');

  test('places the recurring transaction above the transactions heading', () => {
    const file = [
      '# Transaktionen',
      '2025/08/22 Edeka',
      '  Expenses:Food    $2.79',
      '  Assets:Checking',
    ].join('\n');

    const result = insertRecurringTransaction(file, rtText);
    const lines = result.split('\n');
    // No heading is added; the ~ block sits above the transactions heading.
    expect(lines).not.toContain('# recurring transactions');
    const recurIdx = lines.findIndex((l) => l.startsWith('~'));
    const txHeading = lines.indexOf('# Transaktionen');
    expect(recurIdx).toBeGreaterThan(-1);
    expect(recurIdx).toBeLessThan(txHeading);

    // The result still parses cleanly with both kinds of transaction.
    const cache = parse(result, settings);
    expect(cache.parsingErrors).toEqual([]);
    expect(cache.recurringTransactions).toHaveLength(1);
    expect(cache.transactions).toHaveLength(1);
  });

  test('inserts before the first transaction when there is no heading', () => {
    const file = [
      '2025/08/22 Edeka',
      '  Expenses:Food    $2.79',
      '  Assets:Checking',
    ].join('\n');

    const result = insertRecurringTransaction(file, rtText);
    const lines = result.split('\n');
    const recurIdx = lines.findIndex((l) => l.startsWith('~'));
    const txIdx = lines.findIndex((l) => l.startsWith('2025/08/22'));
    expect(lines).not.toContain('# recurring transactions');
    expect(recurIdx).toBeGreaterThan(-1);
    expect(recurIdx).toBeLessThan(txIdx);
  });

  test('appends after an existing recurring transaction', () => {
    const file = [
      '# recurring transactions',
      '',
      formatRecurringTransaction({ ...monthlyRent, id: 'first' }, '$'),
      '',
      '2025/08/22 Edeka',
      '  Expenses:Food    $2.79',
      '  Assets:Checking',
    ].join('\n');

    const result = insertRecurringTransaction(
      file,
      formatRecurringTransaction({ ...monthlyRent, id: 'second' }, '$'),
    );
    expect((result.match(/^~ /gm) || []).length).toBe(2);

    const cache = parse(result, settings);
    expect(cache.parsingErrors).toEqual([]);
    expect(cache.recurringTransactions).toHaveLength(2);
    expect(cache.transactions).toHaveLength(1);
  });

  test('appends to an empty file', () => {
    const result = insertRecurringTransaction('', rtText);
    const cache = parse(result, settings);
    expect(cache.recurringTransactions).toHaveLength(1);
  });
});
