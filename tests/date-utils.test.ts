import {
  bucketTransactions,
  chooseInterval,
  formatDateRangeLabel,
  formatDayRange,
  makeAxisTicks,
  makeBucketNames,
  makeChartLabelFormatter,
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

describe('makeChartLabelFormatter()', () => {
  test('formats day buckets without skipping when there are few', () => {
    const formatter = makeChartLabelFormatter('day', 7);
    expect(formatter('2021-12-01', 0)).toEqual('Dec 1');
    expect(formatter('2021-12-02', 1)).toEqual('Dec 2');
  });
  test('skips labels when there are many buckets', () => {
    const formatter = makeChartLabelFormatter('day', 31);
    expect(formatter('2021-12-01', 0)).toEqual('Dec 1');
    expect(formatter('2021-12-02', 1)).toBeNull();
    expect(formatter('2021-12-04', 3)).toEqual('Dec 4');
  });
  test('formats month buckets with the short year', () => {
    const formatter = makeChartLabelFormatter('month', 12);
    expect(formatter('2021-12-01', 0)).toEqual('Dec 21');
  });
});

describe('makeBucketNames()', () => {
  // The end date is always included as the final bucket so that the most recent
  // transactions are represented in the chart, even when the range does not
  // divide evenly into the interval.
  describe('week', () => {
    // Dec 1 2021 is a Wednesday; intermediate buckets snap to Mondays.
    test('less than a week', () => {
      const result = makeBucketNames(
        'week',
        moment('2021-12-01'),
        moment('2021-12-03'),
      );
      // Dec 6 (first Monday) is after the end date, so no intermediate bucket.
      expect(result).toEqual(['2021-12-01', '2021-12-03']);
    });
    test('exactly a week', () => {
      const result = makeBucketNames(
        'week',
        moment('2021-12-01'),
        moment('2021-12-07'),
      );
      // Dec 6 (Monday) is before Dec 7, so it is included.
      expect(result).toEqual(['2021-12-01', '2021-12-06', '2021-12-07']);
    });
    test('exactly 8 days', () => {
      const result = makeBucketNames(
        'week',
        moment('2021-12-01'),
        moment('2021-12-08'),
      );
      // Dec 6 (Monday) is included; Dec 13 is after the end date.
      expect(result).toEqual(['2021-12-01', '2021-12-06', '2021-12-08']);
    });
    test('longer', () => {
      // Nov 1 2021 is a Monday, so intermediate buckets are just the next Mondays.
      const result = makeBucketNames(
        'week',
        moment('2021-11-01'),
        moment('2021-12-08'),
      );
      expect(result).toEqual([
        '2021-11-01',
        '2021-11-08',
        '2021-11-15',
        '2021-11-22',
        '2021-11-29',
        '2021-12-06',
        '2021-12-08',
      ]);
    });
    test('snaps intermediate buckets to Mondays for an off-boundary start', () => {
      // Dec 1 (Wednesday) → Dec 22 (Wednesday); Mondays in between: 6, 13, 20.
      const result = makeBucketNames(
        'week',
        moment('2021-12-01'),
        moment('2021-12-22'),
      );
      expect(result).toEqual([
        '2021-12-01',
        '2021-12-06',
        '2021-12-13',
        '2021-12-20',
        '2021-12-22',
      ]);
    });
  });
  describe('month', () => {
    test('less than a month', () => {
      const result = makeBucketNames(
        'month',
        moment('2021-12-01'),
        moment('2021-12-03'),
      );
      expect(result).toEqual(['2021-12-01', '2021-12-03']);
    });
    test('slightly over a month', () => {
      const result = makeBucketNames(
        'month',
        moment('2021-12-01'),
        moment('2022-01-01'),
      );
      expect(result).toEqual(['2021-12-01', '2022-01-01']);
    });
    test('does not duplicate the end date when it aligns to a bucket', () => {
      const result = makeBucketNames(
        'month',
        moment('2021-10-01'),
        moment('2021-12-01'),
      );
      expect(result).toEqual(['2021-10-01', '2021-11-01', '2021-12-01']);
    });
    test('snaps intermediate buckets to month starts for an off-boundary start', () => {
      // Only the first (Oct 15) and last (Jun 10) buckets are off a month
      // boundary; everything in between falls on the 1st so the points line up
      // with the axis ticks.
      const result = makeBucketNames(
        'month',
        moment('2025-10-15'),
        moment('2026-06-10'),
      );
      expect(result).toEqual([
        '2025-10-15',
        '2025-11-01',
        '2025-12-01',
        '2026-01-01',
        '2026-02-01',
        '2026-03-01',
        '2026-04-01',
        '2026-05-01',
        '2026-06-01',
        '2026-06-10',
      ]);
    });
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

  test('a single-day range produces a single period', () => {
    const periods = makeIntervalPeriods(
      'month',
      moment('2025-08-21'),
      moment('2025-08-21'),
    );
    expect(fmt(periods)).toEqual([['2025-08-21', '2025-08-21']]);
  });
});

describe('makeAxisTicks()', () => {
  test('month ticks fall on the first of each month within the range', () => {
    const start = moment('2025-10-15');
    const end = moment('2026-06-10');
    const buckets = makeBucketNames('month', start, end);
    const ticks = makeAxisTicks('month', start, end, buckets).map((t) =>
      moment(t).format('YYYY-MM-DD'),
    );
    // The partial first (Oct 15) and last (Jun 10) days are not ticks; the
    // month boundaries between them are.
    expect(ticks).toEqual([
      '2025-11-01',
      '2025-12-01',
      '2026-01-01',
      '2026-02-01',
      '2026-03-01',
      '2026-04-01',
      '2026-05-01',
      '2026-06-01',
    ]);
  });
  test('a start on the first of a month is kept as a tick', () => {
    const start = moment('2025-10-01');
    const end = moment('2025-12-01');
    const buckets = makeBucketNames('month', start, end);
    const ticks = makeAxisTicks('month', start, end, buckets).map((t) =>
      moment(t).format('YYYY-MM-DD'),
    );
    expect(ticks).toEqual(['2025-10-01', '2025-11-01', '2025-12-01']);
  });
  test('day interval ticks at the bucket dates', () => {
    const start = moment('2021-12-01');
    const end = moment('2021-12-03');
    const buckets = makeBucketNames('day', start, end);
    const ticks = makeAxisTicks('day', start, end, buckets).map((t) =>
      moment(t).format('YYYY-MM-DD'),
    );
    expect(ticks).toEqual(buckets);
  });
  test('week ticks fall on Mondays within the range', () => {
    // Dec 1 2021 is a Wednesday; Mondays in range: Dec 6, 13, 20.
    const start = moment('2021-12-01');
    const end = moment('2021-12-22');
    const buckets = makeBucketNames('week', start, end);
    const ticks = makeAxisTicks('week', start, end, buckets).map((t) =>
      moment(t).format('YYYY-MM-DD'),
    );
    expect(ticks).toEqual(['2021-12-06', '2021-12-13', '2021-12-20']);
  });
  test('week ticks keep a Monday start as the first tick', () => {
    // Nov 1 2021 is a Monday; it should appear as the first tick.
    const start = moment('2021-11-01');
    const end = moment('2021-11-22');
    const buckets = makeBucketNames('week', start, end);
    const ticks = makeAxisTicks('week', start, end, buckets).map((t) =>
      moment(t).format('YYYY-MM-DD'),
    );
    expect(ticks).toEqual([
      '2021-11-01',
      '2021-11-08',
      '2021-11-15',
      '2021-11-22',
    ]);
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
