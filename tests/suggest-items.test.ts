import {
  defaultIndex,
  matchTier,
  rankMatches,
  SuggestItem,
  withTypedValue,
} from '../src/ui/suggest-items';

const item = (value: string): SuggestItem => ({ value, group: 0 });

describe('withTypedValue()', () => {
  const amazonPrime = item('Amazon Prime');
  const rewe = item('REWE');
  const all = [amazonPrime, rewe];

  test('puts a new name first, above similar suggestions', () => {
    expect(withTypedValue([amazonPrime], all, ' Amazon ')).toEqual([
      { value: 'Amazon', group: 0, isNew: true },
      amazonPrime,
    ]);
  });

  test('puts an existing name first, ignoring case and spacing', () => {
    expect(withTypedValue([amazonPrime, rewe], all, 'rewe ')).toEqual([
      rewe,
      amazonPrime,
    ]);
    expect(withTypedValue([], all, 'amazon   prime')).toEqual([amazonPrime]);
  });

  test('leaves the matches alone for an empty query', () => {
    expect(withTypedValue(all, all, '  ')).toEqual(all);
  });
});

describe('matchTier()', () => {
  test('ranks a start above a word start above anywhere above fuzzy', () => {
    expect(matchTier('Amazon', 'ama')).toBe(0);
    expect(matchTier('Amazon Prime', 'AMAZON P')).toBe(0);
    expect(matchTier('Amazon Prime', 'prime')).toBe(1);
    expect(matchTier('Expenses:Food', 'food')).toBe(1);
    expect(matchTier('Amazon', 'mazon')).toBe(2);
    // A later occurrence at a word start still counts as one.
    expect(matchTier('Bambus Bar', 'ba')).toBe(0);
    expect(matchTier('Abar Bar', 'bar')).toBe(1);
    expect(matchTier('Amazon', 'amzon')).toBe(3);
  });
});

describe('rankMatches()', () => {
  const amazing = item('Amazing Store');
  const amazon = item('Amazon');
  const lamazone = item('Lamazone');
  const usage = new Map([
    ['Amazon', 5],
    ['Amazing Store', 1],
    ['Lamazone', 9],
  ]);

  test('puts the most used of equally good matches first', () => {
    expect(
      rankMatches([amazing, amazon, lamazone], 'ama', usage, new Map()),
    ).toEqual([amazon, amazing, lamazone]);
  });

  test('keeps the given order on equal usage', () => {
    expect(
      rankMatches([amazing, amazon], 'ama', new Map(), new Map()),
    ).toEqual([amazing, amazon]);
  });

  test('keeps the fuzzy ranking, breaking ties by usage', () => {
    const a = item('Ab');
    const b = item('Ac');
    const c = item('Ad');
    const scores = new Map([
      [a, 0.4],
      [b, 0.2],
      [c, 0.4],
    ]);
    const uses = new Map([['Ad', 3]]);
    expect(rankMatches([a, b, c], 'xyz', uses, scores)).toEqual([b, c, a]);
  });

  test('orders by usage for an empty query', () => {
    expect(
      rankMatches([amazing, amazon, lamazone], ' ', usage, new Map()),
    ).toEqual([lamazone, amazon, amazing]);
  });
});

describe('defaultIndex()', () => {
  const amazon = item('Amazon');
  const lamazone = item('Lamazone');
  const all = [amazon, lamazone];

  test('highlights the best start match below the new value', () => {
    const items = withTypedValue([amazon, lamazone], all, 'ama');
    expect(defaultIndex(items, 'ama', true)).toBe(1);
  });

  test('highlights the new value if nothing starts with the text', () => {
    const items = withTypedValue([lamazone, amazon], all, 'mazon');
    expect(items[0].isNew).toBe(true);
    expect(defaultIndex(items, 'mazon', true)).toBe(0);
  });

  test('highlights an existing value named by the text', () => {
    const items = withTypedValue([amazon], all, 'amazon');
    expect(defaultIndex(items, 'amazon', true)).toBe(0);
  });

  test('highlights nothing in an empty free-text field', () => {
    expect(defaultIndex(all, '', true)).toBe(-1);
  });

  test('highlights the best match without free text', () => {
    expect(defaultIndex([lamazone, amazon], 'mazon', false)).toBe(0);
  });

  describe('preferring existing values', () => {
    const food = item('Expenses:Food');
    const accounts = [food];

    test('highlights a fuzzy match below the new value', () => {
      const items = withTypedValue([food], accounts, 'Expenses:Fod');
      expect(items[0].isNew).toBe(true);
      expect(defaultIndex(items, 'Expenses:Fod', true, true)).toBe(1);
    });

    test('highlights the new value only without any match', () => {
      const items = withTypedValue([], accounts, 'Assets:Wallet');
      expect(items[0].isNew).toBe(true);
      expect(defaultIndex(items, 'Assets:Wallet', true, true)).toBe(0);
    });

    test('highlights the most used value in an empty field', () => {
      expect(defaultIndex(accounts, '', true, true)).toBe(0);
    });
  });
});
