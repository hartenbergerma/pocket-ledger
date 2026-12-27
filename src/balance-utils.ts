import { IntervalPeriod } from './date-utils';
import { getWithDefault, roundCents, union } from './generic-utils';
import type { EnhancedTransaction, TransactionCache } from './parser';
import type { Moment } from 'moment';

export type ChartData = {
  x: string | number | Date;
  y: number | null;
}[];

/**
 * getNetWorthAccounts returns the accounts that make up the net worth: all
 * asset and liability accounts.
 */
export const getNetWorthAccounts = (
  txCache: Pick<TransactionCache, 'assetAccounts' | 'liabilityAccounts'>,
): Set<string> =>
  new Set(union(txCache.assetAccounts, txCache.liabilityAccounts));

/**
 * calcNetWorth sums the balances of the provided net worth accounts (normally
 * all asset and liability accounts).
 */
export const calcNetWorth = (
  balanceData: Map<string, number>,
  netWorthAccounts: Set<string>,
): number =>
  [...balanceData.entries()].reduce((accum, curr) => {
    const [acct, bal] = curr;
    return netWorthAccounts.has(acct) ? accum + bal : accum;
  }, 0);

/**
 * makeNetWorthData creates a list of data points representing the sum of the
 * balances of the provided accounts (normally all asset and liability
 * accounts) over the provided buckets.
 */
export const makeNetWorthData = (
  dailyAccountBalanceMap: Map<string, Map<string, number>>,
  bucketNames: string[],
  netWorthAccounts: Set<string>,
): ChartData =>
  bucketNames.map((bucket) => {
    const balanceData = dailyAccountBalanceMap.get(bucket);
    return {
      x: bucket,
      // null produces a gap in the line chart for dates before recorded data.
      y: balanceData ? calcNetWorth(balanceData, netWorthAccounts) : null,
    };
  });

/**
 * visibleChartBuckets narrows a balance chart's date buckets to those with
 * recorded data. The daily balance map is keyed by date from the first
 * transaction onward, so buckets missing from it lie before any data exists.
 *
 * When the date range begins before the first recorded day (e.g. "Last Year"
 * on a younger ledger), the range-start bucket is among the dropped ones and
 * the line would otherwise begin at the next calendar boundary (the 1st of a
 * month / a Monday). Instead the first recorded day is inserted as the first
 * bucket, so the line always starts with the first transaction — just like a
 * range that begins exactly at the first transaction (all time).
 */
export const visibleChartBuckets = (
  dailyAccountBalanceMap: Map<string, Map<string, number>>,
  dateBuckets: string[],
): string[] => {
  const visible = dateBuckets.filter((bucket) =>
    dailyAccountBalanceMap.has(bucket),
  );
  // Map insertion order is chronological, so the first key is the first day
  // with recorded data. ISO date strings compare correctly as strings.
  const dataStart = dailyAccountBalanceMap.keys().next().value;
  if (
    dataStart &&
    visible.length > 0 &&
    dateBuckets[0] < dataStart &&
    dataStart < visible[0]
  ) {
    visible.unshift(dataStart);
  }
  return visible;
};

/**
 * makeBalanceData creates a list of data points representing the balance of an
 * account over the provided buckets.
 */
export const makeBalanceData = (
  dailyAccountBalanceMap: Map<string, Map<string, number>>,
  bucketNames: string[],
  account: string,
  allAccounts: string[],
): ChartData => {
  const accounts = [...findChildAccounts(account, allAccounts), account];
  return bucketNames.map((bucket) => {
    const accountBalances = dailyAccountBalanceMap.get(bucket);
    // null produces a gap for dates before any data was recorded.
    if (!accountBalances) {
      return { x: bucket, y: null };
    }
    const balance = accounts.reduce(
      (prev, currentAccount) =>
        (accountBalances.get(currentAccount) || 0) + prev,
      0,
    );
    return { x: bucket, y: roundCents(balance) };
  });
};

/**
 * makePeriodDeltaData creates one data point per period, representing the
 * change in balance of an account over exactly that period (inclusive of both
 * endpoints): the balance on the period's last day minus the balance on the
 * day before the period begins.
 */
export const makePeriodDeltaData = (
  dailyAccountBalanceMap: Map<string, Map<string, number>>,
  periods: IntervalPeriod[],
  account: string,
  allAccounts: string[],
): ChartData => {
  const accounts = [...findChildAccounts(account, allAccounts), account];
  return periods.map(({ start, end }) => {
    const accountBalances = dailyAccountBalanceMap.get(
      end.format('YYYY-MM-DD'),
    );
    const prevAccountBalances = dailyAccountBalanceMap.get(
      start.clone().subtract(1, 'day').format('YYYY-MM-DD'),
    );

    // Both dates before any data → gap in the chart.
    if (!accountBalances && !prevAccountBalances) {
      return { x: start.format('YYYY-MM-DD'), y: null };
    }

    const balance = accounts.reduce((prev, currentAccount) => {
      const b1 = prevAccountBalances?.get(currentAccount) || 0;
      const b2 = accountBalances?.get(currentAccount) || 0;
      return b2 - b1 + prev;
    }, 0);

    return { x: start.format('YYYY-MM-DD'), y: roundCents(balance) };
  });
};

/**
 * makeStackedDeltaData creates the data points of makePeriodDeltaData for
 * several accounts whose bars are stacked. An account includes its
 * sub-accounts, so when some of those are shown as well, their part is left
 * out of the account's own bar: otherwise the stack would count it twice.
 */
export const makeStackedDeltaData = (
  dailyAccountBalanceMap: Map<string, Map<string, number>>,
  periods: IntervalPeriod[],
  accounts: string[],
  allAccounts: string[],
): ChartData[] => {
  const totals = new Map(
    accounts.map((account) => [
      account,
      makePeriodDeltaData(
        dailyAccountBalanceMap,
        periods,
        account,
        allAccounts,
      ),
    ]),
  );
  return accounts.map((account) => {
    // Only the topmost shown sub-accounts: they include the ones below them.
    const below = findChildAccounts(account, accounts);
    const topmost = below.filter(
      (child) => !below.some((other) => child.startsWith(other + ':')),
    );
    return (totals.get(account) ?? []).map((point, i) => ({
      x: point.x,
      y:
        point.y === null
          ? null
          : roundCents(
              topmost.reduce(
                (rest, child) => rest - (totals.get(child)?.[i].y ?? 0),
                point.y,
              ),
            ),
    }));
  });
};

/**
 * stackedAccountNames names the bars of makeStackedDeltaData for the legend.
 * An account shown with some of its sub-accounts has only the rest in its own
 * bar, and its name says so. The name is null while nothing is left for that
 * bar in any period.
 */
export const stackedAccountNames = (
  accounts: string[],
  deltas: ChartData[],
): (string | null)[] =>
  accounts.map((account, i) => {
    if (findChildAccounts(account, accounts).length === 0) {
      return account;
    }
    return deltas[i].some((point) => point.y) ? `${account} (other)` : null;
  });

/**
 * makeNetWorthDeltaData creates one data point per period, representing the
 * change in net worth over exactly that period (see makePeriodDeltaData).
 */
export const makeNetWorthDeltaData = (
  dailyAccountBalanceMap: Map<string, Map<string, number>>,
  periods: IntervalPeriod[],
  netWorthAccounts: Set<string>,
): ChartData =>
  periods.map(({ start, end }) => {
    const x = start.format('YYYY-MM-DD');
    const after = dailyAccountBalanceMap.get(end.format('YYYY-MM-DD'));
    const before = dailyAccountBalanceMap.get(
      start.clone().subtract(1, 'day').format('YYYY-MM-DD'),
    );

    // Both dates before any data → gap in the chart.
    if (!after && !before) {
      return { x, y: null };
    }
    const net = (balances?: Map<string, number>): number =>
      balances ? calcNetWorth(balances, netWorthAccounts) : 0;
    return { x, y: roundCents(net(after) - net(before)) };
  });

/**
 * stackBars places the values of one period on top of each other: positive
 * ones up from zero, negative ones down from it, so that no bar covers another.
 */
export const stackBars = (
  values: (number | null)[],
): { from: number; to: number }[] => {
  let up = 0;
  let down = 0;
  return values.map((value) => {
    const y = value ?? 0;
    const from = y < 0 ? down : up;
    const to = from + y;
    if (y < 0) {
      down = to;
    } else {
      up = to;
    }
    return { from, to };
  });
};

/** The lowest and the highest of some values. */
export interface ValueRange {
  low: number;
  high: number;
}

/**
 * linesValueRange returns the lowest and highest value of several lines, either
 * for all dates or for a single one, or null when there is no value.
 */
export const linesValueRange = (
  lines: ChartData[],
  index?: number,
): ValueRange | null => {
  const values = lines
    .flatMap((points) => (index === undefined ? points : [points[index]]))
    .map((point) => point?.y)
    .filter((y): y is number => typeof y === 'number');
  return values.length > 0
    ? { low: Math.min(...values), high: Math.max(...values) }
    : null;
};

/**
 * stackedValueRange returns the lowest and highest value a chart must show to
 * fit stacked bars (see stackBars) and a line drawn over them, either for all
 * periods or for a single one.
 */
export const stackedValueRange = (
  bars: ChartData[],
  line: ChartData | null,
  period?: number,
): ValueRange => {
  const count = Math.max(line?.length ?? 0, ...bars.map((bar) => bar.length));
  const periods = period === undefined ? [...Array(count).keys()] : [period];
  const values = periods.flatMap((i) => [
    line?.[i]?.y ?? 0,
    ...stackBars(bars.map((bar) => bar[i]?.y ?? 0)).map((bar) => bar.to),
  ]);
  return { low: Math.min(0, ...values), high: Math.max(0, ...values) };
};

/** The free space above and below the values, as a share of their range. */
const VALUE_SPACE = 0.03;
/** The smallest range to zoom to, as a share of the range of all values. */
const ZOOM_MIN_RANGE = 0.1;
/** The largest range worth zooming to, as a share of the range of all values. */
const ZOOM_MAX_RANGE = 0.8;
/** How many steps to try between the full range and the closest one. */
const ZOOM_STEPS = 100;

/**
 * addValueSpace adds free space above and below a range of values, without
 * crossing zero unless the values do.
 */
export const addValueSpace = ({ low, high }: ValueRange): ValueRange => {
  const space = VALUE_SPACE * (high - low);
  return {
    low: low >= 0 ? Math.max(0, low - space) : low - space,
    high: high <= 0 ? Math.min(0, high + space) : high + space,
  };
};

/**
 * zoomValueRange returns the range a chart rescales to when a bar or point is
 * selected whose values span `own`, or null to keep the scale of `all` values.
 *
 * It zooms only as far as needed for the amounts beside the values to fit,
 * which `fits` tells for a range. The scale stays for the largest value of the
 * chart and for a single value, as there is nothing to tell apart. The range
 * does not cross zero unless the values do, and it does not make tiny
 * differences look large. Where the amounts fit on none, it is the closest one,
 * unless that would hardly enlarge anything.
 */
export const zoomValueRange = (
  all: ValueRange,
  own: ValueRange,
  fits: (range: ValueRange) => boolean,
): ValueRange | null => {
  const largest = ({ low, high }: ValueRange): number =>
    Math.max(Math.abs(low), Math.abs(high));
  const full = addValueSpace(all);
  if (own.low === own.high || largest(own) >= largest(all) || fits(full)) {
    return null;
  }
  const size = Math.max(
    own.high - own.low,
    ZOOM_MIN_RANGE * (all.high - all.low),
  );
  // Values close to each other sit in the middle of the smallest range, moved
  // where it would cross zero.
  let low = (own.low + own.high - size) / 2;
  if (own.low >= 0) {
    low = Math.max(0, low);
  } else if (own.high <= 0) {
    low = Math.min(-size, low);
  }
  const closest = addValueSpace({ low, high: low + size });

  const between = (from: number, to: number, share: number): number =>
    from + (to - from) * share;
  for (let step = 1; step <= ZOOM_STEPS; step++) {
    const share = step / ZOOM_STEPS;
    const range = {
      low: between(full.low, closest.low, share),
      high: between(full.high, closest.high, share),
    };
    if (own.low >= 0) range.low = Math.max(0, range.low);
    if (own.high <= 0) range.high = Math.min(0, range.high);
    if (fits(range)) {
      return range;
    }
  }
  return closest.high - closest.low > ZOOM_MAX_RANGE * (full.high - full.low)
    ? null
    : closest;
};

/**
 * findChildAccounts returns a list of accounts which are children to the
 * provided account.
 */
export const findChildAccounts = (
  account: string,
  accounts: string[],
): string[] =>
  accounts.filter((candidate) => candidate.startsWith(account + ':'));

/**
 * Of the format <'YYYY-MM-DD': <'l:Credit:Chase': -450>>
 */
export type DailyAccountBalanceChangeMap = Map<string, Map<string, number>>;

/**
 * makeDailyAccountBalanceChangeMap creates a sparse nested map structure that
 * enables looking up the balance change for any account on any date.
 *
 * If an account has no balance change on a date, that key will not be included
 * in the inner map. If a date has no transactions, that key will not be
 * included in the outer map.
 */
export const makeDailyAccountBalanceChangeMap = (
  transactions: EnhancedTransaction[],
): DailyAccountBalanceChangeMap => {
  // This map contains a mapping from every day (YYYY-MM-DD) to account names to
  // a list of all balance changes.
  const txDateAccountMap = new Map<string, Map<string, number[]>>();
  const makeDefaultAccountMap = (): Map<string, number[]> =>
    new Map<string, number[]>();
  const makeDefaultBalanceList = (): number[] => [];
  transactions.forEach((tx) => {
    const normalizedDate = window.moment(tx.value.date).format('YYYY-MM-DD');
    const accounts = getWithDefault(
      txDateAccountMap,
      normalizedDate,
      makeDefaultAccountMap,
    );

    tx.value.expenselines.forEach((line) => {
      if (!('account' in line)) {
        return; // Must be a comment line
      }

      getWithDefault(
        accounts,
        line.dealiasedAccount,
        makeDefaultBalanceList,
      ).push(line.amount);
    });
  });

  // This map rolls up the balance changes for each day (YYYY-MM-DD) and account
  // pair into a single balance change per entry.
  const dateAccountTotalMap = new Map<string, Map<string, number>>();
  txDateAccountMap.forEach((accounts, txDate) => {
    const rolledUpAccountMap = new Map<string, number>();
    dateAccountTotalMap.set(txDate, rolledUpAccountMap);

    accounts.forEach((changes, account) => {
      const sum = roundCents(changes.reduce((prev, curr) => prev + curr, 0));
      rolledUpAccountMap.set(account, sum);
    });
  });

  return dateAccountTotalMap;
};

/**
 *  makeDailyBalanceMap rolls up the provided DailyAccountBalanceChangeMap into
 *  a daily map of the balance of every account on any given day after the
 *  provided first date. Unlike the input map, this map is not sparse and will
 *  include the balance for every account on every day.
 */
export const makeDailyBalanceMap = (
  accounts: string[],
  input: DailyAccountBalanceChangeMap,
  firstDate: Moment,
  lastDate: Moment,
): Map<string, Map<string, number>> => {
  const result = new Map<string, Map<string, number>>();
  const currentDate = firstDate.clone();

  // All accounts start with 0 balance
  let previousData: Map<string, number> = new Map();
  accounts.forEach((accountName) => {
    previousData.set(accountName, 0);
  });

  while (currentDate.isSameOrBefore(lastDate)) {
    const currentDateStr = currentDate.format('YYYY-MM-DD');

    const innerInputMap = input.get(currentDateStr);
    if (innerInputMap) {
      const innerResultMap = new Map<string, number>();

      accounts.forEach((accountName) => {
        const previousValue = previousData.get(accountName) || 0;
        const currentValue = innerInputMap.get(accountName) || 0;
        innerResultMap.set(accountName, previousValue + currentValue);
      });

      result.set(currentDateStr, innerResultMap);
      previousData = innerResultMap;
    } else {
      result.set(currentDateStr, previousData);
    }

    currentDate.add(1, 'day');
  }

  return result;
};
