import {
  bucketTransactions,
  chooseInterval,
  formatDateRangeLabel,
  formatDayRange,
  intervalOptions,
  isReadableInterval,
  makeIntervalPeriods,
  resolveDateRange,
} from '../src/date-utils';
import { EnhancedTransaction, FileBlock } from '../src/parser';
import * as moment from 'moment';

window.moment = moment;

const emptyBlock: FileBlock = {
  firstLine: -1,
  lastLine: -1,
  block: '',
};

describe('chooseInterval()', () => {
  test('short ranges use daily resolution', () => {
    expect(chooseInterval(moment('2021-12-01'), moment('2021-12-08'))).toEqual(
      'day',
    );
    expect(chooseInterval(moment('2021-11-08'), moment('2021-12-08'))).toEqual(
      'day',
    );
  });
  test('medium ranges use weekly resolution', () => {
    expect(chooseInterval(moment('2021-06-08'), moment('2021-12-08'))).toEqual(
      'week',
    );
  });
  test('long ranges use monthly resolution', () => {
    expect(chooseInterval(moment('2020-12-08'), moment('2021-12-08'))).toEqual(
      'month',
    );
  });
  test.each([
    ['2025-06-27', 'month'], // 18 months
    ['2024-12-27', 'quarter'], // 2 years
    ['2021-12-27', 'quarter'], // 5 years
    ['2020-12-27', 'year'], // 6 years
  ])('a range from %p to 2026-12-27 uses %p resolution', (start, interval) => {
    expect(chooseInterval(moment(start), moment('2026-12-27'))).toEqual(
      interval,
    );
  });
});

describe('isReadableInterval()', () => {
  const readable = (start: string, end: string, width: number): string[] =>
    intervalOptions
      .map(({ id }) => id)
      .filter((id) => isReadableInterval(id, moment(start), moment(end), width));

  test('leaves out intervals with too many bars for the width', () => {
    expect(readable('2025-12-27', '2026-12-27', 300)).toEqual([
      'week',
      'month',
      'quarter',
      'year',
    ]);
    expect(readable('2014-12-01', '2026-12-27', 300)).toEqual([
      'quarter',
      'year',
    ]);
    expect(readable('2025-12-27', '2026-12-27', 1500)).toContain('day');
  });
  test('leaves out intervals with a single bar', () => {
    expect(readable('2026-06-02', '2026-06-28', 300)).toEqual(['day', 'week']);
    expect(readable('2026-06-02', '2026-06-02', 300)).toEqual([]);
  });
  test('counts the calendar periods, not the time between the dates', () => {
    // A Sunday and the Monday after it are in two weeks, but in one month.
    expect(readable('2026-06-07', '2026-06-08', 300)).toEqual(['day', 'week']);
  });
  test('counts as many periods as makeIntervalPeriods() makes', () => {
    const [start, end] = [moment('2024-02-15'), moment('2026-11-03')];
    intervalOptions.forEach(({ id }) => {
      const count = makeIntervalPeriods(id, start, end).length;
      expect(isReadableInterval(id, start, end, 4 * count)).toBe(true);
      expect(isReadableInterval(id, start, end, 4 * count - 1)).toBe(false);
    });
  });
});

describe('resolveDateRange()', () => {
  const firstTxDate = moment('2021-01-15');
  test.each([
    ['month', 'day'],
    ['year', 'month'],
  ] as const)('%p range uses %p resolution', (range, interval) => {
    const result = resolveDateRange(range, firstTxDate);
    expect(result.interval).toEqual(interval);
    expect(result.endDate.isSame(moment(), 'day')).toBeTruthy();
  });
  test('all time starts at the first transaction', () => {
    const result = resolveDateRange('all', firstTxDate);
    expect(result.startDate.isSame(firstTxDate, 'day')).toBeTruthy();
    expect(result.endDate.isSame(moment(), 'day')).toBeTruthy();
  });
  test('all time with a recent first transaction uses daily resolution', () => {
    const recentFirstTxDate = moment().subtract(3, 'days');
    const result = resolveDateRange('all', recentFirstTxDate);
    expect(result.interval).toEqual('day');
  });
  test.each(['month', 'year', 'all'] as const)(
    '%p range is normalized to whole days',
    (range) => {
      // A range carrying the current time of day would project the first
      // (midnight) chart point and tick left of the plot area.
      const result = resolveDateRange(range, firstTxDate);
      expect(result.startDate.format('HH:mm:ss.SSS')).toEqual('00:00:00.000');
      expect(result.endDate.format('HH:mm:ss.SSS')).toEqual('00:00:00.000');
    },
  );
});

describe('formatDayRange()', () => {
  test('names a shared year once', () => {
    expect(formatDayRange(moment('2026-03-01'), moment('2026-05-15'))).toEqual(
      '01.03.-15.05.26',
    );
  });

  test('names both years where they differ', () => {
    expect(formatDayRange(moment('2025-12-27'), moment('2026-12-27'))).toEqual(
      '27.12.25-27.12.26',
    );
  });

  test('names a single day once', () => {
    expect(formatDayRange(moment('2026-05-15'), moment('2026-05-15'))).toEqual(
      '15.05.26',
    );
  });
});

describe('formatDateRangeLabel()', () => {
  const end = moment('2026-12-27');

  test('adds the dates to the ranges that count back from today', () => {
    expect(formatDateRangeLabel('month', moment('2026-11-27'), end)).toEqual(
      'Last Month (27.11.-27.12.26)',
    );
    expect(formatDateRangeLabel('year', moment('2025-12-27'), end)).toEqual(
      'Last Year (27.12.25-27.12.26)',
    );
  });

  test('leaves out the dates of all time', () => {
    expect(formatDateRangeLabel('all', moment('2020-01-01'), end)).toEqual(
      'All Time',
    );
  });

  test('names a custom range by its dates alone', () => {
    expect(
      formatDateRangeLabel(
        'custom',
        moment('2026-03-01'),
        moment('2026-05-15'),
      ),
    ).toEqual('01.03.-15.05.26');
  });
});

describe('makeIntervalPeriods()', () => {
  const fmt = (
    periods: { start: moment.Moment; end: moment.Moment }[],
  ): string[][] =>
    periods.map((p) => [
      p.start.format('YYYY-MM-DD'),
      p.end.format('YYYY-MM-DD'),
    ]);

  test('month periods align to calendar months, clipped to the range', () => {
    const periods = makeIntervalPeriods(
      'month',
      moment('2025-08-21'),
      moment('2025-11-10'),
    );
    expect(fmt(periods)).toEqual([
      ['2025-08-21', '2025-08-31'],
      ['2025-09-01', '2025-09-30'],
      ['2025-10-01', '2025-10-31'],
      ['2025-11-01', '2025-11-10'],
    ]);
  });

  test('a range aligned to month boundaries has no partial periods', () => {
    const periods = makeIntervalPeriods(
      'month',
      moment('2025-09-01'),
      moment('2025-10-31'),
    );
    expect(fmt(periods)).toEqual([
      ['2025-09-01', '2025-09-30'],
      ['2025-10-01', '2025-10-31'],
    ]);
  });

  test('week periods align to ISO weeks (Mon-Sun), clipped to the range', () => {
    // Dec 1 2021 is a Wednesday; Dec 16 is a Thursday.
    const periods = makeIntervalPeriods(
      'week',
      moment('2021-12-01'),
      moment('2021-12-16'),
    );
    expect(fmt(periods)).toEqual([
      ['2021-12-01', '2021-12-05'],
      ['2021-12-06', '2021-12-12'],
      ['2021-12-13', '2021-12-16'],
    ]);
  });

  test('day periods cover each day individually', () => {
    const periods = makeIntervalPeriods(
      'day',
      moment('2021-12-01'),
      moment('2021-12-03'),
    );
    expect(fmt(periods)).toEqual([
      ['2021-12-01', '2021-12-01'],
      ['2021-12-02', '2021-12-02'],
      ['2021-12-03', '2021-12-03'],
    ]);
  });

  test('quarter and year periods align to the calendar', () => {
    const start = moment('2025-08-21');
    const end = moment('2026-02-10');
    expect(fmt(makeIntervalPeriods('quarter', start, end))).toEqual([
      ['2025-08-21', '2025-09-30'],
      ['2025-10-01', '2025-12-31'],
      ['2026-01-01', '2026-02-10'],
    ]);
    expect(fmt(makeIntervalPeriods('year', start, end))).toEqual([
      ['2025-08-21', '2025-12-31'],
      ['2026-01-01', '2026-02-10'],
    ]);
  });

  test('a single-day range produces a single period', () => {
    const periods = makeIntervalPeriods(
      'month',
      moment('2025-08-21'),
      moment('2025-08-21'),
    );
    expect(fmt(periods)).toEqual([['2025-08-21', '2025-08-21']]);
  });
});

describe('bucketTransaction()', () => {
  const tx1: EnhancedTransaction = {
    type: 'tx',
    blockLine: -1,
    block: emptyBlock,
    value: {
      date: '2021-12-31',
      payee: 'Costco',
      expenselines: [],
    },
  };
  const tx2: EnhancedTransaction = {
    type: 'tx',
    blockLine: -1,
    block: emptyBlock,
    value: {
      date: '2021-12-15',
      payee: "Trader Joe's",
      expenselines: [],
    },
  };
  const tx3: EnhancedTransaction = {
    type: 'tx',
    blockLine: -1,
    block: emptyBlock,
    value: {
      date: '2021-11-29',
      payee: 'PCC',
      expenselines: [],
    },
  };
  test('when there is only one bucket', () => {
    const result = bucketTransactions(['2021-11-15'], [tx1, tx2, tx3]);
    const entries = [...result.entries()];
    expect(entries).toEqual([[moment('2021-11-15'), [tx1, tx2, tx3]]]);
  });
  test('when a transaction is past the last bucket', () => {
    const result = bucketTransactions(
      ['2021-11-15', '2021-12-01'],
      [tx1, tx2, tx3],
    );
    const entries = [...result.entries()];
    expect(entries).toEqual([
      [moment('2021-11-15'), [tx3]],
      [moment('2021-12-01'), [tx1, tx2]],
    ]);
  });
  test('when there is a transaction exactly on a bucket date', () => {
    const result = bucketTransactions(
      ['2021-11-15', '2021-12-01', '2021-12-15'],
      [tx1, tx2, tx3],
    );
    const entries = [...result.entries()];
    expect(entries).toEqual([
      [moment('2021-11-15'), [tx3]],
      [moment('2021-12-01'), []],
      [moment('2021-12-15'), [tx1, tx2]],
    ]);
  });
  test('when there is a transaction right before a bucket date', () => {
    const result = bucketTransactions(
      ['2021-11-15', '2021-12-01', '2021-12-16'],
      [tx1, tx2, tx3],
    );
    const entries = [...result.entries()];
    expect(entries).toEqual([
      [moment('2021-11-15'), [tx3]],
      [moment('2021-12-01'), [tx2]],
      [moment('2021-12-16'), [tx1]],
    ]);
  });
});
