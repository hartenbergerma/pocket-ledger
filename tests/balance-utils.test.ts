import {
  ChartData,
  DailyAccountBalanceChangeMap,
  findChildAccounts,
  makeBalanceData,
  makeDailyAccountBalanceChangeMap,
  makeDailyBalanceMap,
  makeNetWorthDeltaData,
  makePeriodDeltaData,
  makeStackedDeltaData,
  stackedAccountNames,
  stackedValueRange,
  visibleChartBuckets,
} from '../src/balance-utils';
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
  const buckets = ['2021-12-14', '2021-12-15', '2021-12-16', '2021-12-17'];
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
        buckets,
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
        buckets,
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
  describe('makePeriodDeltaData()', () => {
    // One single-day period per bucket date, mirroring a "day" interval.
    const periods = buckets.map((day) => ({
      start: moment(day),
      end: moment(day),
    }));

    test('When there is no child account', () => {
      const result = makePeriodDeltaData(
        balanceMap,
        periods,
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
        periods,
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
      const periods = buckets.map((day) => ({
        start: moment(day),
        end: moment(day),
      }));
      expect(
        makeNetWorthDeltaData(balanceMap, periods, netWorthAccounts),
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
  describe('stackedValueRange()', () => {
    const series = (...ys: (number | null)[]): ChartData =>
      ys.map((y, i) => ({ x: String(i), y }));

    test('fits the stacked bars and the line', () => {
      expect(
        stackedValueRange([series(10, -5), series(20, -5)], series(-40, 15)),
      ).toEqual({ low: -40, high: 30 });
    });

    test('fits every step of a stack that goes up and down again', () => {
      expect(stackedValueRange([series(50), series(-80)], series(0))).toEqual({
        low: -30,
        high: 50,
      });
    });

    test('always contains zero and skips gaps', () => {
      expect(stackedValueRange([series(null, 5)], series(null, 7))).toEqual({
        low: 0,
        high: 7,
      });
    });
  });
  describe('visibleChartBuckets()', () => {
    // Data recorded from 2021-12-14 through 2021-12-17 (see balanceMap above).
    test('keeps buckets which have recorded data', () => {
      expect(visibleChartBuckets(balanceMap, buckets)).toEqual(buckets);
    });

    test('starts at the first recorded day when the range begins earlier', () => {
      // A "last year"-style range starting before the first transaction: the
      // leading buckets have no data, but the line should still begin at the
      // first transaction rather than at the next calendar boundary.
      const result = visibleChartBuckets(balanceMap, [
        '2021-11-20',
        '2021-12-01',
        '2021-12-15',
        '2021-12-17',
      ]);
      expect(result).toEqual(['2021-12-14', '2021-12-15', '2021-12-17']);
    });

    test('does not inject the data start when the range begins after it', () => {
      const result = visibleChartBuckets(balanceMap, [
        '2021-12-15',
        '2021-12-17',
      ]);
      expect(result).toEqual(['2021-12-15', '2021-12-17']);
    });

    test('returns no buckets when the range ends before any data', () => {
      const result = visibleChartBuckets(balanceMap, [
        '2021-11-01',
        '2021-11-15',
      ]);
      expect(result).toEqual([]);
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
