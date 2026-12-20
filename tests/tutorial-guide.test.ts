import type { FormFill } from '../src/form-utils';
import {
  assignLines,
  filledInAmount,
  guide,
  GuideForm,
  GuideLine,
} from '../src/ui/tutorial-guide';

const example: FormFill = {
  payee: 'Riverside Bistro',
  lines: [
    { dir: 'out', account: 'Assets:Checking', amount: '50.00' },
    { dir: 'out', account: 'Assets:Cash', amount: '5.00' },
    { dir: 'in', account: 'Expenses:Food:Restaurants', amount: '' },
    { dir: 'in', account: 'Liabilities:Friends:Anna', amount: '25.00' },
  ],
};

const line = (dir: GuideLine['dir'], account = '', amount = ''): GuideLine => ({
  dir,
  account,
  amount,
});

const newForm: GuideForm = { payee: '', lines: [line('out'), line('in')] };

describe('assignLines', () => {
  test('gives each line the first example line left with its direction', () => {
    expect(assignLines(example, newForm.lines)).toEqual([0, 2]);
    expect(
      assignLines(example, [line('out'), line('in'), line('in'), line('in')]),
    ).toEqual([0, 2, 3, 1]);
  });

  test('keeps a line with an account of the example on that one', () => {
    expect(
      assignLines(example, [line('out', 'assets:cash '), line('out')]),
    ).toEqual([1, 0]);
  });

  test('leaves a line too many without one', () => {
    const lines = [0, 1, 2, 3, 4].map(() => line('in'));
    expect(assignLines(example, lines)[4]).toBeNull();
  });
});

describe('filledInAmount', () => {
  test('is what balances the example', () => {
    expect(filledInAmount(example)).toBe(30);
  });
});

describe('guide', () => {
  const [checking, cash, restaurants] = example.lines;

  test('shows the line or payee the focused field belongs to', () => {
    expect(guide(example, newForm, { field: 'payee' })).toMatchObject({
      kind: 'payee',
      value: 'Riverside Bistro',
    });
    expect(
      guide(example, newForm, { field: 'account', line: 1 }),
    ).toMatchObject({
      kind: 'line',
      line: 1,
      want: restaurants,
      fix: 'account',
    });
  });

  test('tells whether another line has its account already', () => {
    expect(
      guide(example, newForm, { field: 'account', line: 0 }),
    ).toMatchObject({ line: 0, another: false });
    const form: GuideForm = {
      payee: '',
      lines: [line('out', 'Assets:Checking', '50'), line('in')],
    };
    expect(guide(example, form, { field: 'account', line: 1 })).toMatchObject({
      line: 1,
      another: true,
    });
  });

  test('keeps showing a line until its amount is right too', () => {
    const form: GuideForm = {
      payee: '',
      lines: [line('out', 'Assets:Checking'), line('in')],
    };
    expect(guide(example, form, { field: 'account', line: 0 })).toMatchObject({
      kind: 'line',
      line: 0,
      want: checking,
      fix: 'amount',
    });
  });

  test('moves on to the next line once a line is right', () => {
    const form: GuideForm = {
      payee: '',
      lines: [line('out', 'Assets:Checking', '50.00'), line('in')],
    };
    expect(guide(example, form, { field: 'amount', line: 0 })).toMatchObject({
      kind: 'line',
      line: 1,
      want: restaurants,
      fix: 'account',
    });
  });

  test('then to a line to add, and last to the payee', () => {
    const lines = [
      line('out', 'Assets:Checking', '50'),
      line('in', 'Expenses:Food:Restaurants'),
    ];
    expect(
      guide(example, { payee: '', lines }, { field: 'amount', line: 1 }),
    ).toEqual({ kind: 'add-line', want: cash });
    const all = [
      ...lines,
      line('out', 'Assets:Cash', '5'),
      line('in', 'Liabilities:Friends:Anna', '25'),
    ];
    expect(
      guide(example, { payee: '', lines: all }, { field: 'amount', line: 3 }),
    ).toMatchObject({ kind: 'payee', value: 'Riverside Bistro' });
  });

  test('points at a line that goes the wrong way', () => {
    const form: GuideForm = {
      payee: 'Riverside Bistro',
      lines: [
        line('out', 'Assets:Checking', '50'),
        line('in', 'Expenses:Food:Restaurants'),
        line('in', 'Liabilities:Friends:Anna', '25'),
        line('in', 'Assets:Cash', '5'),
      ],
    };
    expect(guide(example, form, { field: 'account', line: 3 })).toMatchObject({
      kind: 'line',
      line: 3,
      want: cash,
      fix: 'dir',
    });
  });

  test('accepts the amount the form fills in, but no other', () => {
    const form = (amount: string): GuideForm => ({
      payee: 'Riverside Bistro',
      lines: [
        line('out', 'Assets:Checking', '50'),
        line('out', 'Assets:Cash', '5'),
        line('in', 'Expenses:Food:Restaurants', amount),
        line('in', 'Liabilities:Friends:Anna', '25'),
      ],
    });
    expect(guide(example, form(''), null)).toBeNull();
    expect(guide(example, form('30.00'), null)).toBeNull();
    expect(guide(example, form('20'), null)).toMatchObject({
      kind: 'line',
      line: 2,
      want: restaurants,
      fix: 'amount',
    });
  });

  test('asks to remove a line too many', () => {
    const form: GuideForm = {
      payee: 'Riverside Bistro',
      lines: [
        line('out', 'Assets:Checking', '50'),
        line('out', 'Assets:Cash', '5'),
        line('in', 'Expenses:Food:Restaurants'),
        line('in', 'Liabilities:Friends:Anna', '25'),
        line('in'),
      ],
    };
    expect(guide(example, form, null)).toEqual({
      kind: 'remove-line',
      line: 4,
    });
  });

  describe('what is entered wrong', () => {
    const lines = (amount: string): GuideLine[] => [
      line('out', 'Assets:Checking', '50'),
      line('in', 'Expenses:Food:Restaurants', amount),
      line('in'),
    ];
    const noErrors = { account: false, dir: false, amount: false };

    test('shows only once the field is left', () => {
      const form = { payee: 'Riverside Bistro', lines: lines('20') };
      expect(guide(example, form, { field: 'amount', line: 1 })).toEqual({
        kind: 'line',
        line: 1,
        want: restaurants,
        fix: 'amount',
        wrong: noErrors,
        another: true,
      });
      expect(guide(example, form, null)).toMatchObject({
        line: 1,
        wrong: { ...noErrors, amount: true },
      });
    });

    test('comes before the line with the focus', () => {
      const form = { payee: 'Riverside Bistro', lines: lines('20') };
      expect(guide(example, form, { field: 'account', line: 2 })).toMatchObject(
        { kind: 'line', line: 1, fix: 'amount' },
      );
    });

    test('covers the account, the direction and the payee', () => {
      const form: GuideForm = {
        payee: 'Riverside',
        lines: [line('in', 'Assets:Checking', '50'), line('in', 'Food')],
      };
      expect(guide(example, form, { field: 'account', line: 1 })).toEqual({
        kind: 'payee',
        value: 'Riverside Bistro',
        wrong: true,
      });
      expect(
        guide(example, { ...form, payee: '' }, { field: 'payee' }),
      ).toMatchObject({
        line: 0,
        fix: 'dir',
        wrong: { ...noErrors, dir: true },
      });
      expect(
        guide(
          example,
          { ...form, payee: '', lines: [form.lines[1]] },
          { field: 'payee' },
        ),
      ).toMatchObject({ line: 0, wrong: { ...noErrors, account: true } });
    });
  });
});
