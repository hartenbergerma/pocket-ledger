import { getWithDefault } from './generic-utils';
import { EnhancedTransaction } from './parser';
import type { Moment } from 'moment';

export type Interval = 'day' | 'week' | 'month' | 'quarter' | 'year';

export type DateRange = 'month' | 'year' | 'all' | 'custom';

export const dateRangeOptions: { id: DateRange; label: string }[] = [
  { id: 'month', label: 'Last Month' },
  { id: 'year', label: 'Last Year' },
  { id: 'all', label: 'All Time' },
  { id: 'custom', label: 'Custom' },
];

export const intervalOptions: { id: Interval; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: 'Quarter' },
  { id: 'year', label: 'Year' },
];

/** The least width of a bar, with the space beside it, in pixels. */
const MIN_PERIOD_WIDTH = 4;

/**
 * isReadableInterval tells whether a chart of the given width can show the date
 * range at an interval: with more than one bar or point, and with enough room
 * for each of them.
 */
export const isReadableInterval = (
  interval: Interval,
  startDate: Moment,
  endDate: Moment,
  width: number,
): boolean => {
  const unit = interval === 'week' ? 'isoWeek' : interval;
  const count =
    endDate
      .clone()
      .startOf(unit)
      .diff(startDate.clone().startOf(unit), interval) + 1;
  return count > 1 && width / count >= MIN_PERIOD_WIDTH;
};

/**
 * chooseInterval selects a graph resolution which keeps the number of data
 * points reasonable for the provided date range. Months end after 18 months and
 * quarters after 5 years, so that each of them still has room for a label on a
 * phone.
 */
export const chooseInterval = (
  startDate: Moment,
  endDate: Moment,
): Interval => {
  const days = endDate.diff(startDate, 'days');
  if (days <= 35) {
    return 'day';
  } else if (days <= 200) {
    return 'week';
  } else if (days <= 550) {
    return 'month';
  } else if (days <= 1830) {
    return 'quarter';
  }
  return 'year';
};

/**
 * resolveDateRange converts a named date range into concrete start and end
 * dates and an automatically chosen graph resolution. The firstTxDate is used
 * as the beginning of the 'all' range.
 */
export const resolveDateRange = (
  range: DateRange,
  firstTxDate: Moment,
): { startDate: Moment; endDate: Moment; interval: Interval } => {
  // The range is normalized to whole days. Chart buckets and axis ticks are
  // calendar days (local midnight); a range carrying the current time of day
  // (from "now") would project the first midnight point and tick left of the
  // plot area, into the y-axis label gutter.
  const endDate = window.moment().startOf('day');
  let startDate: Moment;
  switch (range) {
    case 'month':
      startDate = endDate.clone().subtract(1, 'month');
      break;
    case 'year':
      startDate = endDate.clone().subtract(1, 'year');
      break;
    case 'all':
      startDate = window.moment.min(firstTxDate.clone(), endDate);
      break;
    case 'custom':
      // Custom ranges are resolved externally via chooseInterval; fall back to all-time.
      startDate = window.moment.min(firstTxDate.clone(), endDate);
      break;
  }
  return { startDate, endDate, interval: chooseInterval(startDate, endDate) };
};

/**
 * formatDayRange writes a range of days in its short form, naming the year only
 * once where both days share it: "01.03.-15.05.26", "27.12.25-27.12.26", or
 * "15.05.26" for a single day.
 */
export const formatDayRange = (start: Moment, end: Moment): string => {
  const last = end.format('DD.MM.YY');
  if (start.isSame(end, 'day')) {
    return last;
  }
  const first = start.format(
    start.year() === end.year() ? 'DD.MM.' : 'DD.MM.YY',
  );
  return `${first}-${last}`;
};

/**
 * formatDateRangeLabel names the time frame chosen above the chart, with its
 * dates where the name does not say them: "Last Month (27.11.-27.12.26)",
 * "All Time", or just the dates of a custom range.
 */
export const formatDateRangeLabel = (
  range: DateRange,
  start: Moment,
  end: Moment,
): string => {
  const dates = formatDayRange(start, end);
  if (range === 'custom') {
    return dates;
  }
  const name = dateRangeOptions.find(({ id }) => id === range)?.label ?? '';
  return range === 'all' ? name : `${name} (${dates})`;
};

/**
 * formatAmountDates names the days the amounts of the account list count: the
 * day of the balances, and the days of the income and expenses. As nothing
 * after today is counted, a time frame that reaches into the future ends today.
 */
export const formatAmountDates = (
  range: DateRange,
  start: Moment,
  end: Moment,
  today: Moment,
): { balance: string; change: string } => {
  const last = end.isBefore(today, 'day') ? end : today;
  return {
    balance: last === today ? 'Today' : formatDayRange(last, last),
    change:
      range === 'custom'
        ? formatDayRange(start, start.isAfter(today, 'day') ? end : last)
        : (dateRangeOptions.find(({ id }) => id === range)?.label ?? ''),
  };
};

/**
 * An IntervalPeriod is one calendar-aligned slice of a date range: a single
 * day, an ISO week (Monday–Sunday) or a calendar month, quarter or year,
 * clipped to the range at both ends.
 */
export interface IntervalPeriod {
  /** Inclusive first day of the period. */
  start: Moment;
  /** Inclusive last day of the period. */
  end: Moment;
}

/**
 * makeIntervalPeriods splits the provided date range into calendar-aligned
 * periods at the provided interval: one entry per day, ISO week (Mon–Sun), or
 * calendar month, quarter or year overlapping the range. The first and last
 * periods are clipped to the range, so e.g. a range starting on the 21st begins
 * with a partial month covering the 21st through the end of that month. Every
 * chart shows one bar or point per period, right above the period's own label:
 * a bar is the change over the period, a point the balance at its end.
 */
export const makeIntervalPeriods = (
  interval: Interval,
  startDate: Moment,
  endDate: Moment,
): IntervalPeriod[] => {
  const unit = interval === 'week' ? 'isoWeek' : interval;
  const periods: IntervalPeriod[] = [];
  let cursor = startDate.clone().startOf('day');
  const last = endDate.clone().startOf('day');
  while (cursor.isSameOrBefore(last)) {
    const end = window.moment.min(
      cursor.clone().endOf(unit).startOf('day'),
      last.clone(),
    );
    periods.push({ start: cursor, end });
    cursor = end.clone().add(1, 'day');
  }
  return periods;
};

/**
 * isWholePeriod tells whether a period covers all of its calendar month,
 * quarter or year, and not only the part of it within the date range.
 */
export const isWholePeriod = (
  { start, end }: IntervalPeriod,
  unit: 'month' | 'quarter' | 'year',
): boolean =>
  start.isSame(end.clone().startOf(unit), 'day') &&
  end.isSame(end.clone().endOf(unit), 'day');

/**
 * bucketTransactions sorts the provided transactions into the appropriate
 * bucket name provided. Transactions will be put in the bucket whose name is
 * most closely the same or before the transaction date.
 *
 * Assumes that bucketNames are in chronological order from earliest to latest.
 */
export const bucketTransactions = (
  bucketNames: string[],
  txs: EnhancedTransaction[],
): Map<Moment, EnhancedTransaction[]> => {
  let firstBucketMoment: Moment;
  const restBucketMoments: Moment[] = [];
  const buckets = new Map<Moment, EnhancedTransaction[]>();
  bucketNames.forEach((name, i) => {
    const m = window.moment(name);
    buckets.set(m, []);

    if (i === 0) {
      firstBucketMoment = m;
    } else {
      restBucketMoments.push(m);
    }
  });

  const makeEmptyBucket = (): EnhancedTransaction[] => [];
  txs.forEach((tx) => {
    let prevBucket = firstBucketMoment;
    for (let i = 0; i < restBucketMoments.length; i++) {
      const m = window.moment(tx.value.date);
      if (m.isBefore(restBucketMoments[i])) {
        break;
      }
      prevBucket = restBucketMoments[i];
    }

    // getWithDefault is only necessary for the type checker here. We just put
    // this bucket in the map, so it will not be missing.
    getWithDefault(buckets, prevBucket, makeEmptyBucket).push(tx);
  });

  return buckets;
};
