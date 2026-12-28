import {
  addValueSpace,
  ChartData,
  DailyAccountBalanceChangeMap,
  findChildAccounts,
  linesValueRange,
  makeAccountAmounts,
  makeBalanceData,
  makeDailyAccountBalanceChangeMap,
  makeDailyBalanceMap,
  makeNetWorthData,
  makeNetWorthDeltaData,
  makePeriodDeltaData,
  makeStackedDeltaData,
  stackBars,
  stackedAccountNames,
  stackedValueRange,
  zoomValueRange,
} from '../src/balance-utils';
import type { IntervalPeriod } from '../src/date-utils';
import { EnhancedTransaction, FileBlock } from '../src/parser';
import * as moment from 'moment';

window.moment = moment;

const emptyBlock: FileBlock = {
  firstLine: -1,
  lastLine: -1,
  block: '',
};

describe('Balance maps', () => {
  const tx4: EnhancedTransaction = {
    type: 'tx',
    blockLine: 0,
    block: emptyBlock,
    value: {
      date: '2021-12-16',
      payee: 'Costco',
      expenselines: [
        {
          account: 'e:Spending Money',
          dealiasedAccount: 'Expenses:Spending Money',
          amount: 100,
          currency: '$',
          reconcile: '',
        },
        {
          account: 'c:Citi',
          dealiasedAccount: 'Credit:Citi',
          reconcile: '',
          amount: -100,
        },
      ],
    },
  };
  const tx5: EnhancedTransaction = {
    type: 'tx',
    blockLine: 0,
    block: emptyBlock,
    value: {
      date: '2021-12-15',
      payee: "Trader Joe's",
      expenselines: [
        {
          account: 'e:Food:Grocery',
          dealiasedAccount: 'Expenses:Food:Grocery',
          amount: 120,
          currency: '$',
          reconcile: '',
        },
        {
          account: 'c:Citi',
          dealiasedAccount: 'Credit:Citi',
          amount: -120,
          reconcile: '',
        },
      ],
    },
  };
  const tx6: EnhancedTransaction = {
    type: 'tx',
    blockLine: 0,
    block: emptyBlock,
    value: {
      date: '2021-12-10',
      payee: 'PCC',
      expenselines: [
        {
          account: 'e:Food:Grocery',
          dealiasedAccount: 'Expenses:Food:Grocery',
          amount: 20,
          currency: '$',
          reconcile: '',
        },
        {
          account: 'c:Citi',
          dealiasedAccount: 'Credit:Citi',
          reconcile: '',
          amount: -20,
        },
      ],
    },
  };

  const expectedDailyAccountBalanceChangeMap: DailyAccountBalanceChangeMap =
    new Map([
      [
        '2021-12-10',
        new Map([
          ['Expenses:Food:Grocery', 20],
          ['Credit:Citi', -20],
        ]),
      ],
      [
        '2021-12-15',
        new Map([
          ['Expenses:Food:Grocery', 120],
          ['Credit:Citi', -120],
        ]),
      ],
      [
        '2021-12-16',
        new Map([
          ['Expenses:Spending Money', 100],
          ['Credit:Citi', -100],
        ]),
      ],
    ]);

  describe('makeDailyAccountBalanceChangeMap()', () => {
    test('simple test', () => {
      const input = [tx4, tx5, tx6];
      const result = makeDailyAccountBalanceChangeMap(input);
      expect(result).toEqual(expectedDailyAccountBalanceChangeMap);
    });
  });

  describe('makeDailyBalanceMap()', () => {
    test('simple test', () => {
      const accounts = [
        'Credit:Citi',
        'Expenses:Spending Money',
        'Expenses:Food:Grocery',
      ];
      const result = makeDailyBalanceMap(
        accounts,
        expectedDailyAccountBalanceChangeMap,
        window.moment('2021-12-08'),
        window.moment('2021-12-20'),
      );
      const expected = new Map([
        [
          '2021-12-08',
          new Map([
            ['Credit:Citi', 0],
            ['Expenses:Spending Money', 0],
            ['Expenses:Food:Grocery', 0],
          ]),
        ],
        [
          '2021-12-09',
          new Map([
            ['Credit:Citi', 0],
            ['Expenses:Spending Money', 0],
            ['Expenses:Food:Grocery', 0],
          ]),
        ],
        [
          '2021-12-10',
          new Map([
            ['Credit:Citi', -20],
            ['Expenses:Spending Money', 0],
            ['Expenses:Food:Grocery', 20],
          ]),
        ],
        [
          '2021-12-11',
          new Map([
            ['Credit:Citi', -20],
            ['Expenses:Spending Money', 0],
            ['Expenses:Food:Grocery', 20],
          ]),
        ],
        [
          '2021-12-12',
          new Map([
            ['Credit:Citi', -20],
            ['Expenses:Spending Money', 0],
            ['Expenses:Food:Grocery', 20],
          ]),
        ],
        [
          '2021-12-13',
          new Map([
            ['Credit:Citi', -20],
            ['Expenses:Spending Money', 0],
            ['Expenses:Food:Grocery', 20],
          ]),
        ],
        [
          '2021-12-14',
          new Map([
            ['Credit:Citi', -20],
            ['Expenses:Spending Money', 0],
            ['Expenses:Food:Grocery', 20],
          ]),
        ],
        [
          '2021-12-15',
          new Map([
            ['Credit:Citi', -140],
            ['Expenses:Spending Money', 0],
            ['Expenses:Food:Grocery', 140],
          ]),
        ],
        [
          '2021-12-16',
          new Map([
            ['Credit:Citi', -240],
            ['Expenses:Spending Money', 100],
            ['Expenses:Food:Grocery', 140],
          ]),
        ],
        [
          '2021-12-17',
          new Map([
            ['Credit:Citi', -240],
            ['Expenses:Spending Money', 100],
            ['Expenses:Food:Grocery', 140],
          ]),
        ],
        [
          '2021-12-18',
          new Map([
            ['Credit:Citi', -240],
            ['Expenses:Spending Money', 100],
            ['Expenses:Food:Grocery', 140],
          ]),
        ],
        [
          '2021-12-19',
          new Map([
            ['Credit:Citi', -240],
            ['Expenses:Spending Money', 100],
            ['Expenses:Food:Grocery', 140],
          ]),
        ],
        [
          '2021-12-20',
          new Map([
            ['Credit:Citi', -240],
            ['Expenses:Spending Money', 100],
            ['Expenses:Food:Grocery', 140],
          ]),
        ],
      ]);
      expect(result).toEqual(expected);
    });
  });
});

describe('make account visualization data', () => {
  const allAccounts = [
    'Expenses:Food',
    'Expenses:Food:Grocery',
    'Expenses:Spending Money',
    'Credit:Citi',
  ];
  const period = (start: string, end: string): IntervalPeriod => ({
    start: moment(start),
    end: moment(end),
  });
  const days = ['2021-12-14', '2021-12-15', '2021-12-16', '2021-12-17'].map(
    (day) => period(day, day),
  );
  const balanceMap: Map<string, Map<string, number>> = new Map([
    [
      '2021-12-14',
      new Map([
        ['Credit:Citi', -20],
        ['Expenses:Spending Money', 0],
        ['Expenses:Food:Grocery', 20],
      ]),
    ],
    [
      '2021-12-15',
      new Map([
        ['Credit:Citi', -20],
        ['Expenses:Spending Money', 0],
        ['Expenses:Food:Grocery', 20],
      ]),
    ],
    [
      '2021-12-16',
      new Map([
        ['Credit:Citi', -150],
        ['Expenses:Spending Money', 0],
        ['Expenses:Food:Grocery', 140],
        ['Expenses:Food', 10],
      ]),
    ],
    [
      '2021-12-17',
      new Map([
        ['Credit:Citi', -250],
        ['Expenses:Spending Money', 100],
        ['Expenses:Food:Grocery', 140],
        ['Expenses:Food', 10],
      ]),
    ],
  ]);

  describe('makeBalanceData()', () => {
    test('When there is no child account', () => {
      const result = makeBalanceData(
        balanceMap,
        days,
        'Expenses:Food:Grocery',
        allAccounts,
      );
      expect(result).toEqual([
        { x: '2021-12-14', y: 20 },
        { x: '2021-12-15', y: 20 },
        { x: '2021-12-16', y: 140 },
        { x: '2021-12-17', y: 140 },
      ]);
    });

    test('When there is a child account', () => {
      const result = makeBalanceData(
        balanceMap,
        days,
        'Expenses:Food',
        allAccounts,
      );
      expect(result).toEqual([
        { x: '2021-12-14', y: 20 },
        { x: '2021-12-15', y: 20 },
        { x: '2021-12-16', y: 150 },
        { x: '2021-12-17', y: 150 },
      ]);
    });
  });
  describe('periods and recorded data', () => {
    // Recorded from 2021-12-14 through 2021-12-17.
    const periods = [
      period('2021-11-01', '2021-11-30'),
      period('2021-12-01', '2021-12-15'),
      period('2021-12-16', '2021-12-31'),
      period('2022-01-01', '2022-01-31'),
    ];
    const values = (data: { y: number | null }[]): (number | null)[] =>
      data.map(({ y }) => y);

    test('a balance is the one at the end of the period', () => {
      expect(
        values(
          makeBalanceData(balanceMap, periods, 'Credit:Citi', allAccounts),
        ),
      ).toEqual([null, -20, -250, null]);
      expect(
        values(
          makeNetWorthData(balanceMap, periods, new Set(['Credit:Citi'])),
        ),
      ).toEqual([null, -20, -250, null]);
    });

    test('a period reaching into the future ends with the last day', () => {
      expect(
        values(
          makePeriodDeltaData(balanceMap, periods, 'Credit:Citi', allAccounts),
        ),
      ).toEqual([null, -20, -230, null]);
      expect(
        values(
          makeNetWorthDeltaData(balanceMap, periods, new Set(['Credit:Citi'])),
        ),
      ).toEqual([null, -20, -230, null]);
    });

    test('a period beginning right after the last day has no change', () => {
      const next = [period('2021-12-18', '2021-12-24')];
      expect(
        values(
          makePeriodDeltaData(balanceMap, next, 'Credit:Citi', allAccounts),
        ),
      ).toEqual([null]);
    });
  });

  describe('makePeriodDeltaData()', () => {
    test('When there is no child account', () => {
      const result = makePeriodDeltaData(
        balanceMap,
        days,
        'Expenses:Food:Grocery',
        allAccounts,
      );
      expect(result).toEqual([
        { x: '2021-12-14', y: 20 },
        { x: '2021-12-15', y: 0 },
        { x: '2021-12-16', y: 120 },
        { x: '2021-12-17', y: 0 },
      ]);
    });

    test('When there is a child account', () => {
      const result = makePeriodDeltaData(
        balanceMap,
        days,
        'Expenses:Food',
        allAccounts,
      );
      expect(result).toEqual([
        { x: '2021-12-14', y: 20 },
        { x: '2021-12-15', y: 0 },
        { x: '2021-12-16', y: 130 },
        { x: '2021-12-17', y: 0 },
      ]);
    });

    test('spanning multiple days, inclusive of both period endpoints', () => {
      const result = makePeriodDeltaData(
        balanceMap,
        [{ start: moment('2021-12-15'), end: moment('2021-12-17') }],
        'Expenses:Food',
        allAccounts,
      );
      // Balance on the 17th (150) minus balance on the 14th (20).
      expect(result).toEqual([{ x: '2021-12-15', y: 130 }]);
    });

    test('periods entirely before any data produce a gap', () => {
      const result = makePeriodDeltaData(
        balanceMap,
        [{ start: moment('2021-12-01'), end: moment('2021-12-02') }],
        'Expenses:Food',
        allAccounts,
      );
      expect(result).toEqual([{ x: '2021-12-01', y: null }]);
    });
  });
  describe('makeStackedDeltaData()', () => {
    const accounts = [
      'Income',
      'Income:Salary',
      'Income:Salary:Bonus',
      'Income:Gifts',
    ];
    const map = new Map([
      [
        '2021-12-14',
        new Map([
          ['Income', 1],
          ['Income:Salary', 100],
          ['Income:Salary:Bonus', 20],
          ['Income:Gifts', 5],
        ]),
      ],
    ]);
    const periods = [
      { start: moment('2021-12-01'), end: moment('2021-12-02') },
      { start: moment('2021-12-14'), end: moment('2021-12-14') },
    ];
    const values = (shown: string[]): (number | null)[] =>
      makeStackedDeltaData(map, periods, shown, accounts).map(
        (points) => points[1].y,
      );

    test('an account shown without its sub-accounts keeps its total', () => {
      expect(values(['Income'])).toEqual([126]);
      expect(values(['Income:Salary', 'Income:Gifts'])).toEqual([120, 5]);
    });

    test('leaves out the shown sub-accounts, in any order', () => {
      expect(values(['Income', 'Income:Salary'])).toEqual([6, 120]);
      expect(values(['Income:Salary', 'Income'])).toEqual([120, 6]);
    });

    test('leaves out nested sub-accounts only once', () => {
      expect(values(accounts)).toEqual([1, 100, 20, 5]);
      expect(values(['Income', 'Income:Salary:Bonus'])).toEqual([106, 20]);
    });

    test('periods before any data stay a gap', () => {
      expect(
        makeStackedDeltaData(
          map,
          periods,
          ['Income', 'Income:Salary'],
          accounts,
        ).map((points) => points[0].y),
      ).toEqual([null, null]);
    });
  });
  describe('stackedAccountNames()', () => {
    const points = (...ys: (number | null)[]): ChartData =>
      ys.map((y, i) => ({ x: String(i), y }));

    test('marks an account whose bar holds only the rest', () => {
      expect(
        stackedAccountNames(
          ['Income', 'Income:Salary'],
          [points(null, 0, 6), points(null, 0, 120)],
        ),
      ).toEqual(['Income (other)', 'Income:Salary']);
    });

    test('leaves out the rest when there is none in any period', () => {
      expect(
        stackedAccountNames(
          ['Income', 'Income:Salary'],
          [points(null, 0, 0), points(null, 0, 120)],
        ),
      ).toEqual([null, 'Income:Salary']);
    });

    test('keeps an account without shown sub-accounts even when empty', () => {
      expect(stackedAccountNames(['Income'], [points(0, 0)])).toEqual([
        'Income',
      ]);
    });
  });
  describe('makeNetWorthDeltaData()', () => {
    const netWorthAccounts = new Set(['Credit:Citi']);

    test('is the change of only the net worth accounts per period', () => {
      expect(
        makeNetWorthDeltaData(balanceMap, days, netWorthAccounts),
      ).toEqual([
        { x: '2021-12-14', y: -20 },
        { x: '2021-12-15', y: 0 },
        { x: '2021-12-16', y: -130 },
        { x: '2021-12-17', y: -100 },
      ]);
    });

    test('periods entirely before any data produce a gap', () => {
      expect(
        makeNetWorthDeltaData(
          balanceMap,
          [{ start: moment('2021-12-01'), end: moment('2021-12-02') }],
          netWorthAccounts,
        ),
      ).toEqual([{ x: '2021-12-01', y: null }]);
    });
  });
  describe('stackBars()', () => {
    test('places positive values above zero and negative ones below', () => {
      expect(stackBars([10, -5, null, 20, -1])).toEqual([
        { from: 0, to: 10 },
        { from: 0, to: -5 },
        { from: 10, to: 10 },
        { from: 10, to: 30 },
        { from: -5, to: -6 },
      ]);
    });
  });

  describe('linesValueRange()', () => {
    const line = (...ys: (number | null)[]): ChartData =>
      ys.map((y, i) => ({ x: String(i), y }));
    const lines = [line(0, 300, 1000, null), line(-100, 500, null, null)];

    test('fits the values of all dates or of one', () => {
      expect(linesValueRange(lines)).toEqual({ low: -100, high: 1000 });
      expect(linesValueRange(lines, 1)).toEqual({ low: 300, high: 500 });
      expect(linesValueRange(lines, 2)).toEqual({ low: 1000, high: 1000 });
    });

    test('is null without a value', () => {
      expect(linesValueRange(lines, 3)).toBeNull();
      expect(linesValueRange(lines, 7)).toBeNull();
      expect(linesValueRange([])).toBeNull();
    });
  });

  describe('addValueSpace()', () => {
    test('adds a little on both sides', () => {
      expect(addValueSpace({ low: -400, high: 600 })).toEqual({
        low: -430,
        high: 630,
      });
    });

    test('does not cross zero unless the values do', () => {
      expect(addValueSpace({ low: 0, high: 1000 })).toEqual({
        low: 0,
        high: 1030,
      });
      expect(addValueSpace({ low: -1010, high: -10 })).toEqual({
        low: -1040,
        high: 0,
      });
    });
  });

  describe('zoomValueRange()', () => {
    const all = { low: -1000, high: 3000 };
    const never = (): boolean => false;
    /** The amounts fit once the chart covers no more than `size`. */
    const fitsWithin =
      (size: number) =>
      ({ low, high }: { low: number; high: number }): boolean =>
        high - low <= size;

    test('keeps the scale when the amounts fit on it', () => {
      const own = { low: -400, high: 600 };
      expect(zoomValueRange(all, own, fitsWithin(4300))).toBeNull();
    });

    test('zooms no further than the amounts need', () => {
      const own = { low: -400, high: 600 };
      const range = zoomValueRange(all, own, fitsWithin(3000));
      // Between the full scale (-1120 to 3120) and the closest (-430 to 630).
      expect(range?.low).toBeCloseTo(-850.9);
      expect(range?.high).toBeCloseTo(2148.9);
    });

    test('zooms to the values and a little space at most', () => {
      expect(zoomValueRange(all, { low: -400, high: 600 }, never)).toEqual({
        low: -430,
        high: 630,
      });
      expect(zoomValueRange(all, { low: 500, high: 1500 }, never)).toEqual({
        low: 470,
        high: 1530,
      });
    });

    test('does not cross zero unless the values do', () => {
      const above = { low: 10, high: 1010 };
      expect(zoomValueRange(all, above, never)).toEqual({ low: 0, high: 1040 });
      expect(zoomValueRange(all, above, fitsWithin(3000))?.low).toEqual(0);
      const below = { low: -1010, high: -10 };
      const debts = { low: -3000, high: 1000 };
      expect(zoomValueRange(debts, below, never)).toEqual({
        low: -1040,
        high: 0,
      });
      expect(zoomValueRange(debts, below, fitsWithin(3000))?.high).toEqual(0);
    });

    test('covers at least a tenth of all values', () => {
      expect(zoomValueRange(all, { low: 1000, high: 1100 }, never)).toEqual({
        low: 838,
        high: 1262,
      });
      expect(zoomValueRange(all, { low: 0, high: 10 }, never)).toEqual({
        low: 0,
        high: 412,
      });
      expect(zoomValueRange(all, { low: -20, high: -10 }, never)).toEqual({
        low: -412,
        high: 0,
      });
    });

    test('keeps the scale for the largest value, above or below zero', () => {
      expect(
        zoomValueRange(
          { low: -900, high: 1000 },
          { low: 0, high: 1000 },
          never,
        ),
      ).toBeNull();
      expect(
        zoomValueRange(
          { low: -1000, high: 900 },
          { low: -1000, high: 0 },
          never,
        ),
      ).toBeNull();
    });

    test('keeps the scale for a single value', () => {
      expect(zoomValueRange(all, { low: 500, high: 500 }, never)).toBeNull();
    });

    test('keeps the scale when zooming would not help', () => {
      expect(zoomValueRange(all, { low: -800, high: 2900 }, never)).toBeNull();
    });
  });

  describe('stackedValueRange()', () => {
    const series = (...ys: (number | null)[]): ChartData =>
      ys.map((y, i) => ({ x: String(i), y }));

    test('fits the stacked bars and the line', () => {
      expect(
        stackedValueRange([series(10, -5), series(20, -5)], series(-40, 15)),
      ).toEqual({ low: -40, high: 30 });
    });

    test('stacks negative values down from zero', () => {
      expect(stackedValueRange([series(50), series(-80)], null)).toEqual({
        low: -80,
        high: 50,
      });
    });

    test('fits a single period', () => {
      const bars = [series(1000, 20), series(500, -5)];
      expect(stackedValueRange(bars, null, 1)).toEqual({ low: -5, high: 20 });
      expect(stackedValueRange(bars, series(0, 40), 1)).toEqual({
        low: -5,
        high: 40,
      });
    });

    test('always contains zero and skips gaps', () => {
      expect(stackedValueRange([series(null, 5)], series(null, 7))).toEqual({
        low: 0,
        high: 7,
      });
    });
  });
});

describe('findChildAccounts', () => {
  test('when an account should match', () => {
    const accounts = [
      'Expenses:Food',
      'Expenses:Food:Grocery',
      'Expenses:Food:Restaurants',
    ];
    const results = findChildAccounts('Expenses:Food', accounts);
    expect(results).toEqual([
      'Expenses:Food:Grocery',
      'Expenses:Food:Restaurants',
    ]);
  });

  test('does not match incorrectly', () => {
    const accounts = [
      'Expenses:Fo',
      'Expenses:Food',
      'Expenses:Food:Grocery',
      'Expenses:Food:Restaurants',
    ];
    const results = findChildAccounts('Expenses:Fo', accounts);
    expect(results).toEqual([]);
  });
});

describe('makeAccountAmounts()', () => {
  const day = (date: string): moment.Moment => moment(date);
  // From December 1st to 28th, "today".
  const daily = makeDailyBalanceMap(
    ['Assets:Checking', 'Expenses:Food'],
    new Map([
      ['2026-12-01', new Map([['Assets:Checking', 100]])],
      [
        '2026-12-10',
        new Map([
          ['Assets:Checking', -10.1],
          ['Expenses:Food', 10.1],
        ]),
      ],
      [
        '2026-12-20',
        new Map([
          ['Assets:Checking', -20.2],
          ['Expenses:Food', 20.2],
        ]),
      ],
      ['2027-01-05', new Map([['Expenses:Food', 500]])],
    ]),
    day('2026-12-01'),
    day('2026-12-28'),
  );
  const amounts = (start: string, end: string): (number | undefined)[] => {
    const { balances, changes } = makeAccountAmounts(
      daily,
      day(start),
      day(end),
    );
    return [balances.get('Assets:Checking'), changes.get('Expenses:Food')];
  };

  test('the balance at the end and the change over the time frame', () => {
    expect(amounts('2026-12-15', '2026-12-28')).toEqual([69.7, 20.2]);
    expect(amounts('2026-12-10', '2026-12-10')).toEqual([89.9, 10.1]);
  });

  test('the change since the first transaction', () => {
    expect(amounts('2026-12-01', '2026-12-28')[1]).toBeCloseTo(30.3, 5);
    expect(amounts('2026-01-01', '2026-12-10')).toEqual([89.9, 10.1]);
  });

  test('stops today when the time frame reaches into the future', () => {
    expect(amounts('2026-12-15', '2027-01-31')).toEqual([69.7, 20.2]);
    expect(amounts('2027-01-01', '2027-01-31')).toEqual([69.7, undefined]);
  });

  test('nothing before the first transaction', () => {
    expect(amounts('2026-01-01', '2026-01-31')).toEqual([undefined, undefined]);
  });
});
