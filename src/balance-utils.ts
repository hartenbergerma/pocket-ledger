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
 * stackedValueRange returns the lowest and highest value a chart must show to
 * fit bars stacked on top of each other from zero, and a line drawn over them.
 */
export const stackedValueRange = (
  bars: ChartData[],
  line: ChartData,
): { low: number; high: number } => {
  const values = [0, ...line.map((point) => point.y ?? 0)];
  line.forEach((_, i) => {
    let top = 0;
    bars.forEach((bar) => {
      top += bar[i]?.y ?? 0;
      values.push(top);
    });
  });
  return { low: Math.min(...values), high: Math.max(...values) };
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
