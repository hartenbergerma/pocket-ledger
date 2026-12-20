import type { FormFill } from '../src/form-utils';
import {
  assignLines,
  filledInAmount,
  guide,
  GuideForm,
  GuideLine,
  mistakes,
} from '../src/ui/tutorial-guide';

const example: FormFill = {
  payee: 'Riverside Bistro',
  lines: [
    { dir: 'out', account: 'Assets:Checking', amount: '50.00' },
    { dir: 'out', account: 'Assets:Cash', amount: '5.00' },
    { dir: 'in', account: 'Liabilities:Friends:Anna', amount: '25.00' },
    { dir: 'in', account: 'Expenses:Food:Restaurants', amount: '' },
  ],
};

const line = (dir: GuideLine['dir'], account = '', amount = ''): GuideLine => ({
  dir,
  account,
  amount,
});

const newForm: GuideForm = { payee: '', lines: [line('out'), line('in')] };

describe('assignLines', () => {
  test('gives each line the example line in its place', () => {
    expect(assignLines(example, newForm.lines)).toEqual([0, 1]);
    expect(
      assignLines(example, [line('out', 'assets:cash '), line('out')]),
    ).toEqual([0, 1]);
  });

  test('leaves a line too many without one', () => {
    const lines = [0, 1, 2, 3, 4].map(() => line('in'));
    expect(assignLines(example, lines)).toEqual([0, 1, 2, 3, null]);
  });
});

describe('filledInAmount', () => {
  test('is what balances the example', () => {
    expect(filledInAmount(example)).toBe(30);
  });
});

describe('mistakes', () => {
  test('marks every part entered wrong, but not while typing in it', () => {
    const form: GuideForm = {
      payee: 'Riverside',
      lines: [
        line('out', 'Assets:Checking', '40'),
        line('in', 'Assets:Cash', '5'),
        line('in', 'Food'),
      ],
    };
    const none = { account: false, dir: false, amount: false };
    expect(mistakes(example, form, null)).toEqual({
      payee: true,
      lines: [
        { ...none, amount: true },
        { ...none, dir: true },
        { ...none, account: true },
        none,
      ],
    });
    expect(mistakes(example, form, { field: 'payee' }).payee).toBe(false);
    expect(
      mistakes(example, form, { field: 'amount', line: 0 }).lines[0],
    ).toEqual(none);
  });
});

describe('guide', () => {
  const [checking, cash, anna, restaurants] = example.lines;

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
      want: cash,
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
      want: cash,
      fix: 'account',
    });
  });

  test('then to a line to add, and last to the payee', () => {
    const lines = [
      line('out', 'Assets:Checking', '50'),
      line('out', 'Assets:Cash', '5'),
    ];
    expect(
      guide(example, { payee: '', lines }, { field: 'amount', line: 1 }),
    ).toEqual({ kind: 'add-line', want: anna });
    const all = [
      ...lines,
      line('in', 'Liabilities:Friends:Anna', '25'),
      line('in', 'Expenses:Food:Restaurants'),
    ];
    expect(
      guide(example, { payee: '', lines: all }, { field: 'amount', line: 3 }),
    ).toMatchObject({ kind: 'payee', value: 'Riverside Bistro' });
  });

  test('points at a line that goes the wrong way', () => {
    const form: GuideForm = {
      payee: 'Riverside Bistro',
      lines: [line('out', 'Assets:Checking', '50'), line('in', 'Assets:Cash')],
    };
    expect(guide(example, form, { field: 'account', line: 1 })).toMatchObject({
      kind: 'line',
      line: 1,
      want: cash,
      fix: 'dir',
    });
  });

  test('takes the lines only in the order of the example', () => {
    const form: GuideForm = {
      payee: 'Riverside Bistro',
      lines: [
        line('out', 'Assets:Checking', '50'),
        line('in', 'Liabilities:Friends:Anna', '25'),
      ],
    };
    expect(guide(example, form, null)).toMatchObject({
      kind: 'line',
      line: 1,
      want: cash,
      fix: 'account',
      wrong: { account: true, dir: false, amount: true },
    });
  });

  test('accepts the amount the form fills in, but no other', () => {
    const form = (amount: string): GuideForm => ({
      payee: 'Riverside Bistro',
      lines: [
        line('out', 'Assets:Checking', '50'),
        line('out', 'Assets:Cash', '5'),
        line('in', 'Liabilities:Friends:Anna', '25'),
        line('in', 'Expenses:Food:Restaurants', amount),
      ],
    });
    expect(guide(example, form(''), null)).toBeNull();
    expect(guide(example, form('30.00'), null)).toBeNull();
    expect(guide(example, form('20'), null)).toMatchObject({
      kind: 'line',
      line: 3,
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
        line('in', 'Liabilities:Friends:Anna', '25'),
        line('in', 'Expenses:Food:Restaurants'),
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
      line('out', 'Assets:Cash', amount),
      line('in'),
    ];
    const noErrors = { account: false, dir: false, amount: false };

    test('shows only once the field is left', () => {
      const form = { payee: 'Riverside Bistro', lines: lines('20') };
      expect(guide(example, form, { field: 'amount', line: 1 })).toEqual({
        kind: 'line',
        line: 1,
        want: cash,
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
