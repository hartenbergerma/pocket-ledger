import { EnhancedTransaction, FileBlock, parse } from '../src/parser';
import { settingsWithDefaults } from '../src/settings';
import {
  addSearchToken,
  filterByAccount,
  filterByPayeeExact,
  filterBySearch,
  filterByTag,
  filterTransactions,
  formatComment,
  formatDisplayDate,
  formatTransaction,
  getCurrency,
  getLinkFromComment,
  getMemoFromComment,
  getPostingsForPayee,
  getTagsFromComment,
  getTotal,
  getTransactionKind,
  getTransactionLink,
  getTransactionTag,
  makeAccountTree,
  matchesSearch,
  moneyFlow,
  Node,
  parseSearchQuery,
  sanitizeTag,
  searchableRecurring,
  searchableTx,
  searchHasToken,
  shortenAccountName,
  sortAccountTree,
  sortTransactionsForDisplay,
  toggleSearchToken,
  untypedAccounts,
  usageScores,
  usageWeight,
} from '../src/transaction-utils';
import { assert } from 'console';
import * as moment from 'moment';

window.moment = moment;

const defaultAccountType = parse('', settingsWithDefaults({})).accountType;

const emptyBlock: FileBlock = {
  firstLine: -1,
  lastLine: -1,
  block: '',
};

describe('formatting a transaction into ledger', () => {
  test('a transaction with a line comment and reconciliation symbol', () => {
    const contents = `2021-04-20 Obsidian
    b:CreditUnion    $-20.00
  ! e:Spending Money    ; Inline comment
    ; line comment`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    if (txCache.transactions.length !== 1 || !txCache.transactions[0]) {
      assert(false);
      return; // Appease the type checker
    }
    const output = formatTransaction(txCache.transactions[0], '$');
    expect(output).toEqual('\n' + contents);
  });
  test('a transaction with non-default currency', () => {
    const contents = `2021-04-20 Obsidian
  ! b:CreditUnion    €-20.00
  * e:Spending Money`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    if (txCache.transactions.length !== 1 || !txCache.transactions[0]) {
      assert(false);
      return; // Appease the type checker
    }
    const output = formatTransaction(txCache.transactions[0], '$');
    expect(output).toEqual('\n' + contents);
  });
  test('a transaction with a memo and a tag in the comment', () => {
    const contents = `2021-04-20 Obsidian    ; lunch with team #work
    b:CreditUnion    $-20.00
  ! e:Spending Money`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    if (txCache.transactions.length !== 1 || !txCache.transactions[0]) {
      assert(false);
      return; // Appease the type checker
    }
    expect(txCache.transactions[0].value.comment).toEqual(
      'lunch with team #work',
    );
    const output = formatTransaction(txCache.transactions[0], '$');
    expect(output).toEqual('\n' + contents);
  });
  test('when the tx has the minimum allowed values', () => {
    const tx: EnhancedTransaction = {
      type: 'tx',
      blockLine: -1,
      block: emptyBlock,
      value: {
        date: '2021/12/31',
        payee: 'test-payee',
        expenselines: [
          {
            account: 'test-account-1',
            dealiasedAccount: 'test-account-1',
            amount: 10.0,
            currency: '$',
            reconcile: '',
          },
          {
            account: 'test-account-2',
            dealiasedAccount: 'test-account-2',
            amount: -10.0,
            currency: '$',
            reconcile: '',
          },
        ],
      },
    };

    const expected = [
      '',
      '2021/12/31 test-payee',
      '    test-account-1    $10.00',
      '    test-account-2    $-10.00',
    ].join('\n');

    const result = formatTransaction(tx, '$');
    expect(result).toEqual(expected);
  });

  const reformat = (contents: string): string => {
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    expect(txCache.transactions).toHaveLength(1);
    return formatTransaction(txCache.transactions[0], '$').slice(1);
  };

  test.each([
    ['the first', ['', '$10.00', '$-25.00', '$-5.00']],
    ['a middle', ['$20.00', '$10.00', '', '$-5.00']],
    ['the last', ['$20.00', '$10.00', '$-25.00', '']],
    ['no', ['$20.00', '$10.00', '$-25.00', '$-5.00']],
  ])(
    'the order is kept, and %s amount left empty stays as it is',
    (_name, [food, home, card, cash]) => {
      const contents = [
        '2021-04-20 Shop',
        `    e:Food    ${food}`.trimEnd(),
        `    e:Home    ${home}`.trimEnd(),
        `    b:Card    ${card}`.trimEnd(),
        `    b:Cash    ${cash}`.trimEnd(),
      ].join('\n');
      expect(reformat(contents)).toEqual(contents);
    },
  );

  test('comment-only lines stay where they are', () => {
    const contents = `2021-04-20 Shop
    ; at the top
    e:Food
    ; about the food
    b:Checking    $-20.00
    ; about the account`;
    expect(reformat(contents)).toEqual(contents);
  });
});

describe('formatDisplayDate()', () => {
  test('normalizes slash-separated dates to ISO', () => {
    expect(formatDisplayDate('2021/04/20')).toEqual('2021-04-20');
  });
  test('leaves ISO dates unchanged', () => {
    expect(formatDisplayDate('2021-04-20')).toEqual('2021-04-20');
  });
});

describe('getTotal()', () => {
  test('simple test', () => {
    const tx: EnhancedTransaction = {
      type: 'tx',
      blockLine: -1,
      block: emptyBlock,
      value: {
        date: '2021/12/04',
        payee: 'Testing',
        expenselines: [
          {
            amount: 40,
            currency: '$',
            account: 'account1',
            dealiasedAccount: 'account1',
            reconcile: '',
          },
          {
            account: 'account2',
            dealiasedAccount: 'account2',
            amount: 20,
            reconcile: '',
          },
          {
            amount: -60,
            currency: '$',
            account: 'account3',
            dealiasedAccount: 'account3',
            reconcile: '',
          },
        ],
      },
    };
    const result = getTotal(tx, '$', defaultAccountType);
    expect(result).toEqual('$60.00');
  });

  // The total of an expense or income is how much the user's own (asset and
  // liability) accounts change together; a transfer shows the amount moved.
  const totalOf = (contents: string): string => {
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    return getTotal(txCache.transactions[0], '$', txCache.accountType);
  };

  test('an expense split with a friend counts only what the user spent', () => {
    expect(
      totalOf(`2026-12-01 Riverside Bistro
    Expenses:Food:Restaurants    $30.00
    Liabilities:Friends:Anna    $25.00
    Assets:Cash    $-5.00
    Assets:Checking`),
    ).toEqual('−$30.00');
  });

  test('a purchase on a credit card is an expense of its amount', () => {
    expect(
      totalOf(`2026-12-01 Corner Grocery
    Expenses:Food:Groceries    $64.20
    Liabilities:Credit Card`),
    ).toEqual('−$64.20');
  });

  test('a refund is income: money back from an expense account', () => {
    expect(
      totalOf(`2026-12-01 Corner Grocery
    Assets:Checking    $20.00
    Expenses:Food:Groceries`),
    ).toEqual('+$20.00');
  });

  test('income is how much the own accounts gain', () => {
    expect(
      totalOf(`2026-12-01 Salary
    Assets:Checking    $3000.00
    Income:Salary`),
    ).toEqual('+$3000.00');
  });

  test('a transfer between own accounts shows the amount moved', () => {
    expect(
      totalOf(`2026-12-01 Credit card payment
    Liabilities:Credit Card    $180.00
    Assets:Checking`),
    ).toEqual('$180.00');
    expect(
      totalOf(`2026-12-01 Lent to Anna
    Liabilities:Friends:Anna    $40.00
    Liabilities:Credit Card`),
    ).toEqual('$40.00');
  });

  test('initial balances total what the accounts hold together', () => {
    expect(
      totalOf(`2026-12-01 Initial balances
    Assets:Checking    $2450.00
    Liabilities:Credit Card    $-180.00
    Equity:Opening Balances`),
    ).toEqual('$2270.00');
    expect(
      totalOf(`2026-12-01 Initial balances
    Assets:Checking    $300.00
    Liabilities:Credit Card    $-800.00
    Equity:Opening Balances`),
    ).toEqual('−$500.00');
    expect(
      totalOf(`2026-12-01 Initial balances
    Assets:Checking    $100.00
    Liabilities:Credit Card    $-100.00
    Equity:Opening Balances`),
    ).toEqual('$0.00');
  });
});

describe('getCurrency()', () => {
  test('When the first expense line has a currency', () => {
    const tx: EnhancedTransaction = {
      type: 'tx',
      blockLine: -1,
      block: emptyBlock,
      value: {
        date: '2021/12/04',
        payee: 'Testing',
        expenselines: [
          {
            amount: 40,
            currency: 'L',
            account: 'account1',
            dealiasedAccount: 'account1',
            reconcile: '',
          },
          {
            amount: -40,
            account: 'account3',
            dealiasedAccount: 'account3',
            reconcile: '',
          },
        ],
      },
    };
    const result = getCurrency(tx, '$');
    expect(result).toEqual('L');
  });
  test('When the second expense line has a currency', () => {
    const tx: EnhancedTransaction = {
      type: 'tx',
      blockLine: -1,
      block: emptyBlock,
      value: {
        date: '2021/12/04',
        payee: 'Testing',
        expenselines: [
          {
            amount: -40,
            account: 'account1',
            dealiasedAccount: 'account1',
            reconcile: '',
          },
          {
            amount: 40,
            currency: 'L',
            account: 'account3',
            dealiasedAccount: 'account3',
            reconcile: '',
          },
        ],
      },
    };
    const result = getCurrency(tx, '$');
    expect(result).toEqual('L');
  });
  test('When the transaction does not specify a currency', () => {
    const tx: EnhancedTransaction = {
      type: 'tx',
      blockLine: -1,
      block: emptyBlock,
      value: {
        date: '2021/12/04',
        payee: 'Testing',
        expenselines: [
          {
            amount: 40,
            account: 'account1',
            dealiasedAccount: 'account1',
            reconcile: '',
          },
          {
            amount: -40,
            account: 'account3',
            dealiasedAccount: 'account3',
            reconcile: '',
          },
        ],
      },
    };
    const result = getCurrency(tx, '$');
    expect(result).toEqual('$');
  });
});

describe('makeAccountTree()', () => {
  test('When the tree is empty', () => {
    const input: Node[] = [];
    makeAccountTree(input, 'e:Food:Grocery');
    const expected = [
      {
        id: 'e',
        account: 'e',
        subRows: [
          {
            id: 'e:Food',
            account: 'Food',
            subRows: [{ id: 'e:Food:Grocery', account: 'Grocery' }],
          },
        ],
      },
    ];
    expect(input).toEqual(expected);
  });
  test('When adding to existing leaf', () => {
    const input = [
      { id: 'e', account: 'e', subRows: [{ id: 'e:Food', account: 'Food' }] },
    ];
    makeAccountTree(input, 'e:Food:Grocery');
    const expected = [
      {
        id: 'e',
        account: 'e',
        subRows: [
          {
            id: 'e:Food',
            account: 'Food',
            subRows: [{ id: 'e:Food:Grocery', account: 'Grocery' }],
          },
        ],
      },
    ];
    expect(input).toEqual(expected);
  });
  test('When adding a new branch', () => {
    const input = [
      {
        id: 'e',
        account: 'e',
        subRows: [
          {
            id: 'e:Food',
            account: 'Food',
            subRows: [{ id: 'e:Food:Grocery', account: 'Grocery' }],
          },
        ],
      },
    ];
    makeAccountTree(input, 'e:Bills:Electricity');
    const expected = [
      {
        id: 'e',
        account: 'e',
        subRows: [
          {
            id: 'e:Food',
            account: 'Food',
            subRows: [{ id: 'e:Food:Grocery', account: 'Grocery' }],
          },
          {
            id: 'e:Bills',
            account: 'Bills',
            subRows: [{ id: 'e:Bills:Electricity', account: 'Electricity' }],
          },
        ],
      },
    ];
    expect(input).toEqual(expected);
  });
});

describe('sortAccountTree()', () => {
  test('Basic sort', () => {
    const input = [
      {
        id: 'e',
        account: 'e',
        subRows: [
          {
            id: 'e:Food',
            account: 'Food',
            subRows: [{ id: 'e:Food:Grocery', account: 'Grocery' }],
          },
          {
            id: 'e:Bills',
            account: 'Bills',
            subRows: [{ id: 'e:Bills:Electricity', account: 'Electricity' }],
          },
        ],
      },
      { id: 'alpha', account: 'alpha' },
    ];
    sortAccountTree(input);
    const expected = [
      { id: 'alpha', account: 'alpha' },
      {
        id: 'e',
        account: 'e',
        subRows: [
          {
            id: 'e:Bills',
            account: 'Bills',
            subRows: [{ id: 'e:Bills:Electricity', account: 'Electricity' }],
          },
          {
            id: 'e:Food',
            account: 'Food',
            subRows: [{ id: 'e:Food:Grocery', account: 'Grocery' }],
          },
        ],
      },
    ];
    expect(input).toEqual(expected);
  });
});

describe('sortTransactionsForDisplay()', () => {
  const settings = settingsWithDefaults({});

  test('newest date first, most recently added first within a day', () => {
    const file = [
      '2026-06-15 Kino',
      '  Ausgaben:Freizeit    €10.40',
      '  Vermögen:Bank:Wise',
      '',
      '2026-06-18 Eschborn',
      '  Ausgaben:Freizeit:Sport    €115.00',
      '  Vermögen:Bank:Wise',
      '',
      '2026-06-18 Scalable',
      '  Vermögen:Bank:Scalable    €3.18',
      '  Einnahmen:Anlagen',
      '',
      '2026-06-18 Aliexpress',
      '  Ausgaben:Freizeit:Sonstiges    €7.00',
      '  Vermögen:Bank:Sparkasse',
    ].join('\n');
    const cache = parse(file, settings);
    expect(cache.parsingErrors).toEqual([]);

    const ordered = sortTransactionsForDisplay(cache.transactions).map(
      (t) => t.value.payee,
    );
    // The 2026-06-18 entries are newest; within that day the one written last in
    // the file (Aliexpress) comes first, then Scalable, then Eschborn; the older
    // Kino is last.
    expect(ordered).toEqual(['Aliexpress', 'Scalable', 'Eschborn', 'Kino']);
  });
});

describe('filterTransactions', () => {
  const tx1: EnhancedTransaction = {
    type: 'tx',
    blockLine: -1,
    block: emptyBlock,
    value: {
      date: '2021-12-31',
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
          dealiasedAccount: 'Credit:City',
          amount: -100,
          reconcile: '',
        },
      ],
    },
  };
  const tx2: EnhancedTransaction = {
    type: 'tx',
    blockLine: -1,
    block: emptyBlock,
    value: {
      date: '2021-12-30',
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
          amount: -120,
          account: 'c:Citi',
          dealiasedAccount: 'Credit:City',
          reconcile: '',
        },
      ],
    },
  };
  const tx3: EnhancedTransaction = {
    type: 'tx',
    blockLine: -1,
    block: emptyBlock,
    value: {
      date: '2021-12-29',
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
          amount: -20,
          account: 'c:Citi',
          dealiasedAccount: 'Credit:City',
          reconcile: '',
        },
      ],
    },
  };
  test('When there are no filters', () => {
    const input = [tx1, tx2, tx3];
    const result = filterTransactions(input);
    expect(result).toEqual(input);
  });

  describe('filterByAccount', () => {
    test('When the account matches', () => {
      const input = [tx1, tx2, tx3];
      const result = filterTransactions(
        input,
        filterByAccount('e:Spending Money'),
      );
      expect(result).toEqual([tx1]);
    });
    test('When the no accounts match', () => {
      const input = [tx1, tx2, tx3];
      const result = filterTransactions(
        input,
        filterByAccount('e:House:Maintenance'),
      );
      expect(result).toEqual([]);
    });
    test('When there are multiple matches', () => {
      const input = [tx1, tx2, tx3];
      const result = filterTransactions(
        input,
        filterByAccount('e:Food:Grocery'),
      );
      expect(result).toEqual([tx2, tx3]);
    });
    test('When filtering by dealiased account name', () => {
      const input = [tx1, tx2, tx3];
      const result = filterTransactions(
        input,
        filterByAccount('Expenses:Food:Grocery'),
      );
      expect(result).toEqual([tx2, tx3]);
    });
  });

  describe('filterByPayee', () => {
    test('When the payee matches', () => {
      const input = [tx1, tx2, tx3];
      const result = filterTransactions(input, filterByPayeeExact('Costco'));
      expect(result).toEqual([tx1]);
    });
    test('When there are no matches', () => {
      const input = [tx1, tx2, tx3];
      const result = filterTransactions(
        input,
        filterByPayeeExact('Home Depot'),
      );
      expect(result).toEqual([]);
    });
  });

  describe('filterBySearch', () => {
    const memoTx: EnhancedTransaction = {
      type: 'tx',
      blockLine: -1,
      block: emptyBlock,
      value: {
        date: '2021-12-28',
        payee: 'Amazon',
        comment: 'birthday present #gifts',
        expenselines: [
          {
            account: 'e:Shopping',
            dealiasedAccount: 'Expenses:Shopping',
            amount: 30,
            currency: '$',
            reconcile: '',
            comment: 'wireless headphones',
          },
          {
            amount: -30,
            account: 'c:Citi',
            dealiasedAccount: 'Credit:City',
            reconcile: '',
          },
        ],
      },
    };

    test('an empty query matches everything', () => {
      const input = [tx1, tx2, memoTx];
      expect(filterTransactions(input, filterBySearch(''))).toEqual(input);
      expect(filterTransactions(input, filterBySearch('   '))).toEqual(input);
    });

    test('matches on the payee, case-insensitively', () => {
      const input = [tx1, tx2, memoTx];
      expect(filterTransactions(input, filterBySearch('costco'))).toEqual([
        tx1,
      ]);
      expect(filterTransactions(input, filterBySearch('joe'))).toEqual([tx2]);
    });

    test('matches on the transaction memo (excluding tags)', () => {
      const input = [tx1, tx2, memoTx];
      expect(filterTransactions(input, filterBySearch('birthday'))).toEqual([
        memoTx,
      ]);
      // The tag text itself is not part of the searchable memo.
      expect(filterTransactions(input, filterBySearch('gifts'))).toEqual([]);
    });

    test('matches on a per-posting memo', () => {
      const input = [tx1, tx2, memoTx];
      expect(filterTransactions(input, filterBySearch('headphones'))).toEqual([
        memoTx,
      ]);
    });
  });

  describe('search queries', () => {
    const mk = (
      payee: string,
      comment?: string,
      lineComment?: string,
    ): EnhancedTransaction => ({
      type: 'tx',
      blockLine: -1,
      block: emptyBlock,
      value: {
        date: '2026-12-01',
        payee,
        comment,
        expenselines: [
          {
            account: 'Expenses:Pets',
            dealiasedAccount: 'Expenses:Pets',
            amount: 10,
            reconcile: '',
            comment: lineComment,
          },
          {
            account: 'Assets:Checking',
            dealiasedAccount: 'Assets:Checking',
            amount: -10,
            reconcile: '',
          },
        ],
      },
    });
    const dogFood = mk('Fressnapf', 'dry food #dog');
    const dogToy = mk('Toy Shop', '#dog #fun');
    const catFood = mk('Fressnapf', 'wet food #cat');
    const rent = mk('Landlord', 'rent #recurring-ab12cd');
    const other = mk('Landlord', '#recurring-zz99');
    const receipt = mk('Shop', '[[receipts/food.jpg]]', 'lamp');
    const all = [dogFood, dogToy, catFood, rent, other, receipt];
    const search = (q: string): EnhancedTransaction[] =>
      all.filter((tx) => matchesSearch(searchableTx(tx), parseSearchQuery(q)));

    test('parseSearchQuery splits tags and words', () => {
      expect(parseSearchQuery('  #Dog  Dry FOOD # ')).toEqual({
        tags: ['dog'],
        words: ['dry', 'food'],
      });
    });

    test('a tag and a word must both match', () => {
      expect(search('#dog food')).toEqual([dogFood]);
      expect(search('#DOG')).toEqual([dogFood, dogToy]);
    });

    test('several tags are combined with AND', () => {
      expect(search('#dog #fun')).toEqual([dogToy]);
    });

    test('every word must match somewhere', () => {
      expect(search('fressnapf wet')).toEqual([catFood]);
      expect(search('lamp')).toEqual([receipt]);
    });

    test('tolerates typos, prefixes and accents', () => {
      const fuzzy = [
        mk('Amazon'),
        mk('Lieferando', 'pizza'),
        mk('Café Müller'),
        mk('Jon'),
      ];
      const find = (q: string): string[] =>
        fuzzy
          .filter((tx) => matchesSearch(searchableTx(tx), parseSearchQuery(q)))
          .map((tx) => tx.value.payee);
      expect(find('amzon')).toEqual(['Amazon']);
      expect(find('lieferndo')).toEqual(['Lieferando']);
      expect(find('liefr pizza')).toEqual(['Lieferando']);
      expect(find('liefr pasta')).toEqual([]);
      expect(find('muller')).toEqual(['Café Müller']);
      expect(find('cafe')).toEqual(['Café Müller']);
      // Short words must match exactly.
      expect(find('joe')).toEqual([]);
      expect(find('jon')).toEqual(['Jon']);
    });

    test('a tag combines with a fuzzy word', () => {
      expect(search('#dog fressnap')).toEqual([dogFood]);
      expect(search('#cat fresnapf')).toEqual([catFood]);
    });

    test('the link is not searched', () => {
      expect(search('receipts')).toEqual([]);
    });

    test('#recurring and #recurring-<id>', () => {
      expect(search('#recurring')).toEqual([rent, other]);
      expect(search('#recurring-ab12cd')).toEqual([rent]);
      expect(search('#recurring-ab12cd rent')).toEqual([rent]);
    });

    test('schedules match by their id, tags and text', () => {
      const rt = {
        id: 'ab12cd',
        payee: 'Landlord',
        comment: 'rent #home',
        expenselines: [],
      };
      const m = (q: string): boolean =>
        matchesSearch(searchableRecurring(rt), parseSearchQuery(q));
      expect(m('#recurring-ab12cd')).toBe(true);
      expect(m('#recurring-zz99')).toBe(false);
      expect(m('#recurring')).toBe(true);
      expect(m('#home landlord')).toBe(true);
      expect(m('#dog')).toBe(false);
    });

    test('toggleSearchToken adds and removes tokens', () => {
      expect(toggleSearchToken('', '#dog')).toEqual('#dog');
      expect(toggleSearchToken(' food ', '#dog')).toEqual('food #dog');
      expect(toggleSearchToken('#Dog food', '#dog')).toEqual('food');
      expect(toggleSearchToken('#dog', '#dog')).toEqual('');
    });

    test('addSearchToken only ever adds', () => {
      expect(addSearchToken('', '#dog')).toEqual('#dog');
      expect(addSearchToken('food', '#dog')).toEqual('food #dog');
      expect(addSearchToken('#Dog food', '#dog')).toEqual('#Dog food');
    });

    test('searchHasToken', () => {
      expect(searchHasToken('food #Dog', '#dog')).toBe(true);
      expect(searchHasToken('#doghouse', '#dog')).toBe(false);
    });
  });

  describe('mutliple filters', () => {
    test('When the payee and account match different transactions', () => {
      const input = [tx1, tx2, tx3];
      const result = filterTransactions(
        input,
        filterByPayeeExact('PCC'),
        filterByAccount('e:Spending Money'),
      );
      expect(result).toEqual([tx1, tx3]);
    });
    test('When matching multiple of the same filter', () => {
      const input = [tx1, tx2, tx3];
      const result = filterTransactions(
        input,
        filterByPayeeExact('PCC'),
        filterByPayeeExact("Trader Joe's"),
      );
      expect(result).toEqual([tx2, tx3]);
    });
  });
});

describe('moneyFlow()', () => {
  const flow = (
    ...postings: [string, number][]
  ): ReturnType<typeof moneyFlow> =>
    moneyFlow(
      postings.map(([account, amount]) => ({ account, amount })),
      defaultAccountType,
    );

  test('money leaving the own accounts is an expense', () => {
    expect(flow(['Expenses:Food', 20], ['Assets:Checking', -20])).toEqual({
      kind: 'expense',
      total: -20,
    });
    expect(
      flow(
        ['Assets:Checking', -50],
        ['Assets:Cash', -5],
        ['Expenses:Food:Restaurants', 30],
        ['Liabilities:Friends:Anna', 25],
      ),
    ).toEqual({ kind: 'expense', total: -30 });
  });

  test('money arriving in the own accounts is income', () => {
    expect(flow(['Assets:Checking', 500], ['Income:Salary', -500])).toEqual({
      kind: 'income',
      total: 500,
    });
    // A refund: money back from an expense account.
    expect(flow(['Assets:Checking', 20], ['Expenses:Food', -20])).toEqual({
      kind: 'income',
      total: 20,
    });
  });

  test('money moving between own accounts is a transfer of the amount moved', () => {
    expect(flow(['Liabilities:Visa', 100], ['Assets:Checking', -100])).toEqual({
      kind: 'transfer',
      total: 100,
    });
  });

  test('untypedAccounts() lists the accounts without a type, most used first', () => {
    const txCache = parse(
      `account Bank:Savings

2026-12-01 Grocer
    Spending:Groceries    $20.00
    Bank:Checking

2026-12-02 Grocer
    Spending:Groceries    $15.00
    Assets:Cash`,
      settingsWithDefaults({}),
    );
    expect(untypedAccounts(txCache)).toEqual([
      'Spending:Groceries',
      'Bank:Checking',
      'Bank:Savings',
    ]);
    expect(untypedAccounts(parse('', settingsWithDefaults({})))).toEqual([]);
  });

  test('initial balances are a transfer of what the accounts hold', () => {
    expect(
      flow(
        ['Assets:Checking', 300],
        ['Liabilities:Credit Card', -800],
        ['Equity:Opening Balances', 500],
      ),
    ).toEqual({ kind: 'transfer', total: -500 });
  });
});

describe('getTransactionKind()', () => {
  test('classifies by the account prefixes', () => {
    const contents = `2021-01-01 Grocer
    Expenses:Food    $20.00
    Assets:Checking

2021-01-02 Employer
    Assets:Checking    $500.00
    Income:Salary

2021-01-03 Card payment
    Liabilities:Visa    $100.00
    Assets:Checking`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(
      txCache.transactions.map((tx) =>
        getTransactionKind(tx, txCache.accountType),
      ),
    ).toEqual(['expense', 'income', 'transfer']);
  });

  test('declared account types take precedence over the prefixes', () => {
    const contents = `account Vermögen    ; type: A
account Ausgaben    ; type: X
account Einnahmen   ; type: R
account Expenses:Side Hustle ; type: R

2021-01-01 Grocer
    Ausgaben:Lebensmittel    €20.00
    Vermögen:Bank

2021-01-02 Employer
    Vermögen:Bank    €500.00
    Einnahmen:Gehalt

2021-01-03 Client
    Assets:Checking    $100.00
    Expenses:Side Hustle`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    expect(
      txCache.transactions.map((tx) =>
        getTransactionKind(tx, txCache.accountType),
      ),
    ).toEqual(['expense', 'income', 'income']);
  });
});

describe('getPostingsForPayee()', () => {
  const accountsOf = (txs: EnhancedTransaction[], payee: string): string[] =>
    getPostingsForPayee(txs, payee).map((p) => p.account);

  test('Returns the accounts with their signed amounts', () => {
    const contents = `2021-01-01 ACME
    Expenses:Office    $20.00
    Assets:Checking`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    expect(getPostingsForPayee(txCache.transactions, 'ACME')).toEqual([
      { account: 'Expenses:Office', amount: 20 },
      { account: 'Assets:Checking', amount: -20 },
    ]);
  });

  test('The most recent transaction wins, whatever its type', () => {
    const contents = `2021-01-01 ACME
    Expenses:Office    $20.00
    Assets:Checking

2021-02-01 ACME
    Assets:Checking    $500.00
    Income:Consulting`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    expect(accountsOf(txCache.transactions, 'ACME')).toEqual([
      'Assets:Checking',
      'Income:Consulting',
    ]);
  });

  test('When the payee has not been used before', () => {
    const contents = `2021-01-01 Starbucks
    Expenses:Food:Coffee    $5.00
    Assets:Checking`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    expect(accountsOf(txCache.transactions, 'Unknown')).toEqual([]);
  });

  test('Returns the accounts in order for a simple transaction', () => {
    const contents = `2021-01-01 Starbucks
    Expenses:Food:Coffee    $5.00
    Assets:Checking`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    expect(accountsOf(txCache.transactions, 'Starbucks')).toEqual([
      'Expenses:Food:Coffee',
      'Assets:Checking',
    ]);
  });

  test('Returns all accounts when more than two are involved', () => {
    const contents = `2021-03-01 Paycheck
    Assets:Checking    $1000.00
    Income:Salary    $-800.00
    Liabilities:Loan    $-200.00`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    expect(accountsOf(txCache.transactions, 'Paycheck')).toEqual([
      'Assets:Checking',
      'Income:Salary',
      'Liabilities:Loan',
    ]);
  });

  test('Returns the accounts from the most recent transaction', () => {
    const contents = `2021-01-01 Starbucks
    Expenses:Food:Coffee    $5.00
    Assets:Checking

2021-06-01 Starbucks
    Expenses:Food:Coffee    $4.00
    Liabilities:Visa`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    expect(accountsOf(txCache.transactions, 'Starbucks')).toEqual([
      'Expenses:Food:Coffee',
      'Liabilities:Visa',
    ]);
  });

  test('Most recent is by date, not file order', () => {
    const contents = `2021-06-01 Starbucks
    Expenses:Food:Coffee    $4.00
    Liabilities:Visa

2021-01-01 Starbucks
    Expenses:Food:Coffee    $5.00
    Assets:Checking`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    expect(accountsOf(txCache.transactions, 'Starbucks')).toEqual([
      'Expenses:Food:Coffee',
      'Liabilities:Visa',
    ]);
  });

  test('Returns dealiased account names', () => {
    const contents = `alias e=Expenses
alias b=Assets:Banking

2021-02-01 Aliased
    e:Food    $10.00
    b:Main`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    expect(accountsOf(txCache.transactions, 'Aliased')).toEqual([
      'Expenses:Food',
      'Assets:Banking:Main',
    ]);
  });
});

describe('tags', () => {
  describe('sanitizeTag()', () => {
    test.each([
      ['coffee', 'coffee'],
      ['#coffee', 'coffee'],
      ['##coffee', 'coffee'],
      ['  #coffee  ', 'coffee'],
      ['#coffee.', 'coffee'],
      ['#work,', 'work'],
      ['multi word tag', 'multi-word-tag'],
      ['#multi word', 'multi-word'],
      ['Urlaub', 'Urlaub'],
      ['#nested/sub', 'nested/sub'],
      ['', ''],
      ['#', ''],
    ])('sanitizeTag(%p) === %p', (input, expected) => {
      expect(sanitizeTag(input)).toEqual(expected);
    });
  });

  describe('getTagsFromComment()', () => {
    test.each<[string | undefined, string[]]>([
      [undefined, []],
      ['', []],
      ['just a memo', []],
      ['#coffee', ['coffee']],
      ['lunch with team #work', ['work']],
      ['#groceries #weekly', ['groceries', 'weekly']],
      ['memo #a more text #b', ['a', 'b']],
      ['# notatag', []],
      ['#coffee.', ['coffee']],
    ])('getTagsFromComment(%p) === %p', (input, expected) => {
      expect(getTagsFromComment(input)).toEqual(expected);
    });
  });

  describe('getMemoFromComment()', () => {
    test.each<[string | undefined, string]>([
      [undefined, ''],
      ['', ''],
      ['#coffee', ''],
      ['lunch with team #work', 'lunch with team'],
      ['memo #a more text #b', 'memo more text'],
      ['just a memo', 'just a memo'],
    ])('getMemoFromComment(%p) === %p', (input, expected) => {
      expect(getMemoFromComment(input)).toEqual(expected);
    });
  });

  describe('formatComment()', () => {
    test('with neither a memo nor tags returns undefined', () => {
      expect(formatComment('', [])).toBeUndefined();
    });
    test('with only a memo', () => {
      expect(formatComment('lunch', [])).toEqual('lunch');
    });
    test('with only a tag', () => {
      expect(formatComment('', ['work'])).toEqual('#work');
    });
    test('with both a memo and a tag', () => {
      expect(formatComment('lunch', ['work'])).toEqual('lunch #work');
    });
    test('round trips with the comment parsers', () => {
      const comment = formatComment('lunch with team', ['work']);
      expect(getMemoFromComment(comment)).toEqual('lunch with team');
      expect(getTagsFromComment(comment)).toEqual(['work']);
    });
  });

  describe('links in comments', () => {
    const comment =
      'weekly shop #food [[Attachments/receipts/2026-12-13 Rewe.jpg]]';

    test.each<[string | undefined, string | undefined]>([
      [undefined, undefined],
      ['', undefined],
      ['just a memo #tag', undefined],
      ['[[receipt.pdf]]', 'receipt.pdf'],
      [comment, 'Attachments/receipts/2026-12-13 Rewe.jpg'],
      ['[[]]', undefined],
    ])('getLinkFromComment(%p) === %p', (input, expected) => {
      expect(getLinkFromComment(input)).toEqual(expected);
    });

    test('the link is not part of the memo or the tags', () => {
      expect(getMemoFromComment(comment)).toEqual('weekly shop');
      expect(getTagsFromComment(comment)).toEqual(['food']);
    });

    test('formatComment writes the link last', () => {
      expect(formatComment('shop', ['food'], 'a b.jpg')).toEqual(
        'shop #food [[a b.jpg]]',
      );
      expect(formatComment('', [], 'a.jpg')).toEqual('[[a.jpg]]');
      expect(formatComment('shop', [], '')).toEqual('shop');
    });

    test('round trips through the ledger file', () => {
      const contents = `2026-12-13 Rewe    ; ${comment}
    Expenses:Food    €42.10
    Assets:Checking`;
      const txCache = parse(contents, settingsWithDefaults({}));
      expect(txCache.parsingErrors).toEqual([]);
      const tx = txCache.transactions[0];
      expect(getTransactionLink(tx)).toEqual(
        'Attachments/receipts/2026-12-13 Rewe.jpg',
      );
      expect(txCache.tags).toEqual(['food']);
      const reparsed = parse(
        formatTransaction(tx, '€'),
        settingsWithDefaults({}),
      ).transactions[0];
      expect(getTransactionLink(reparsed)).toEqual(getTransactionLink(tx));
    });
  });

  describe('getTransactionTag() and filterByTag()', () => {
    const contents = `2021-01-01 Grocery Store    ; weekly shop #groceries
    Expenses:Food    $40.00
    Assets:Checking

2021-01-02 Cinema    ; #fun
    Expenses:Entertainment    $15.00
    Assets:Checking

2021-01-03 Gas Station
    Expenses:Auto    $30.00
    Assets:Checking`;
    const txCache = parse(contents, settingsWithDefaults({}));

    test('the file has no parsing errors', () => {
      expect(txCache.parsingErrors).toEqual([]);
    });

    test('collects the unique tags in the cache, sorted', () => {
      expect(txCache.tags).toEqual(['fun', 'groceries']);
    });

    test('getTransactionTag returns the tag, or empty when untagged', () => {
      expect(getTransactionTag(txCache.transactions[0])).toEqual('groceries');
      expect(getTransactionTag(txCache.transactions[1])).toEqual('fun');
      expect(getTransactionTag(txCache.transactions[2])).toEqual('');
    });

    test('filterByTag keeps only transactions with the tag', () => {
      const result = filterTransactions(
        txCache.transactions,
        filterByTag('groceries'),
      );
      expect(result).toHaveLength(1);
      expect(result[0].value.payee).toEqual('Grocery Store');
    });

    test('filterByTag returns nothing for an unused tag', () => {
      expect(
        filterTransactions(txCache.transactions, filterByTag('missing')),
      ).toEqual([]);
    });
  });
});

describe('shortenAccountName()', () => {
  test('0 keeps the full name', () => {
    expect(shortenAccountName('Ausgaben:Wohnen:Miete', 0)).toEqual(
      'Ausgaben:Wohnen:Miete',
    );
  });
  test('keeps the last segments', () => {
    expect(shortenAccountName('Ausgaben:Wohnen:Miete', 2)).toEqual(
      'Wohnen:Miete',
    );
    expect(shortenAccountName('Ausgaben:Wohnen:Miete', 1)).toEqual('Miete');
  });
  test('more segments than the name has keeps the full name', () => {
    expect(shortenAccountName('Assets:Checking', 3)).toEqual('Assets:Checking');
    expect(shortenAccountName('Checking', 1)).toEqual('Checking');
  });
});

describe('usage decay', () => {
  const now = window.moment('2026-12-17');
  const daysAgo = (days: number): moment.Moment => now.clone().subtract(days, 'days');

  test('halves the weight every six months', () => {
    expect(usageWeight(now, now)).toBe(1);
    expect(
      usageWeight(now.clone().subtract(182.5 * 24, 'hours'), now),
    ).toBeCloseTo(0.5);
    expect(usageWeight(daysAgo(365), now)).toBeCloseTo(0.25, 2);
  });

  test('counts a future date as today and a bad date as nothing', () => {
    expect(usageWeight(now.clone().add(30, 'days'), now)).toBe(1);
    expect(
      usageWeight(window.moment('not a date', 'YYYY-MM-DD', true), now),
    ).toBe(0);
  });

  test('ranks a few recent uses above many very old ones', () => {
    const uses = [
      ...Array.from({ length: 10 }, () => ({
        name: 'Old',
        date: daysAgo(1100),
      })),
      { name: 'New', date: daysAgo(10) },
      { name: 'New', date: daysAgo(40) },
    ];
    const scores = usageScores(uses, now);
    expect(scores.get('New')).toBeGreaterThan(scores.get('Old') ?? 0);
  });

  test('parse() fills payeeUsage and accountUsage', () => {
    // parse() weighs by the real date, so date the uses relative to today.
    const day = (ago: number): string =>
      window.moment().subtract(ago, 'days').format('YYYY/MM/DD');
    const contents = `
${day(1)} Rewe
    Expenses:Food    $10.00
    Assets:Checking

${day(365)} Rewe
    Expenses:Food    $10.00
    Assets:Checking
`;
    const txCache = parse(contents, settingsWithDefaults({}));
    expect(txCache.parsingErrors).toEqual([]);
    expect(txCache.payeeUsage.get('Rewe')).toBeGreaterThan(1);
    expect(txCache.payeeUsage.get('Rewe')).toBeLessThan(2);
    expect(txCache.accountUsage.get('Expenses:Food')).toEqual(
      txCache.payeeUsage.get('Rewe'),
    );
  });
});
