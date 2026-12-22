/**
 * The tour's guide through its example on phones (see tutorialSteps.tsx):
 * from what the form holds and which field has the focus, the one thing to
 * enter or do next. Kept apart from the page so it can be tested.
 */

import type { Direction, FormFill } from '../form-utils';

/** A line of the form as the page shows it, its amount as typed. */
export interface GuideLine {
  dir: Direction;
  account: string;
  amount: string;
}

export interface GuideForm {
  payee: string;
  lines: GuideLine[];
}

/** The field with the focus, by line index. */
export type GuideFocus =
  { field: 'payee' } | { field: 'account' | 'amount'; line: number } | null;

/** A line of the example: its amount empty where the form fills it in. */
export type ExampleLine = FormFill['lines'][number];

/**
 * The parts of a line that hold something wrong: entered in a field the
 * user has left (not while typing), or the line's direction once its
 * account is right.
 */
export interface LineErrors {
  account: boolean;
  dir: boolean;
  amount: boolean;
}

/**
 * What to do next:
 * - payee: enter the example's payee (`wrong`: something else is entered);
 * - line: make line `line` of the form `want` (`fix` is the first part of it
 *   that is not right yet, `wrong` the parts entered wrong, `another`:
 *   another line has its account already);
 * - add-line: add a line, for `want`;
 * - remove-line: remove line `line`, one too many.
 */
export type Instruction =
  | { kind: 'payee'; value: string; wrong: boolean }
  | {
      kind: 'line';
      line: number;
      want: ExampleLine;
      fix: 'account' | 'dir' | 'amount';
      wrong: LineErrors;
      another: boolean;
    }
  | { kind: 'add-line'; want: ExampleLine }
  | { kind: 'remove-line'; line: number };

const same = (a: string, b: string): boolean =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

const amountOf = (s: string): number => parseFloat(s);

/**
 * assignLines tells which line of the example each line of the form is for
 * (null: none, the form has a line too many). The example is entered in its
 * own order, so line i of the form is for line i of the example, whatever it
 * holds.
 */
export const assignLines = (
  example: FormFill,
  lines: GuideLine[],
): (number | null)[] =>
  lines.map((_line, i) => (i < example.lines.length ? i : null));

/** The amount the form fills in for the example's empty one. */
export const filledInAmount = (example: FormFill): number =>
  Math.abs(
    example.lines.reduce((sum, e) => {
      const n = amountOf(e.amount);
      return Number.isNaN(n) ? sum : sum + (e.dir === 'in' ? n : -n);
    }, 0),
  );

/**
 * checkLine compares line i of the form with the example's line in its
 * place: the first part to fix (null: none) and the parts entered wrong.
 */
const checkLine = (
  example: FormFill,
  form: GuideForm,
  focus: GuideFocus,
  i: number,
): { fix: 'account' | 'dir' | 'amount' | null; wrong: LineErrors } => {
  const want = example.lines[i];
  const line = form.lines[i];
  const typingIn = (field: 'account' | 'amount'): boolean =>
    focus !== null &&
    focus.field === field &&
    'line' in focus &&
    focus.line === i;
  const accountRight = same(line.account, want.account);
  const dirRight = line.dir === want.dir;
  const n = amountOf(line.amount);
  const amountRight =
    want.amount === ''
      ? line.amount.trim() === '' ||
        Math.abs(n - filledInAmount(example)) < 0.005
      : Math.abs(n - amountOf(want.amount)) < 0.005;
  const wrong: LineErrors = {
    account:
      !accountRight && line.account.trim() !== '' && !typingIn('account'),
    dir: accountRight && !dirRight,
    amount: !amountRight && line.amount.trim() !== '' && !typingIn('amount'),
  };
  const fix = !accountRight
    ? 'account'
    : !dirRight
      ? 'dir'
      : !amountRight
        ? 'amount'
        : null;
  return { fix, wrong };
};

/** Whether a payee other than the example's is entered (field left). */
const payeeWrong = (
  example: FormFill,
  form: GuideForm,
  focus: GuideFocus,
): boolean =>
  !same(form.payee, example.payee) &&
  form.payee.trim() !== '' &&
  focus?.field !== 'payee';

/** What is entered wrong: the payee and each line of the example. */
export interface Mistakes {
  payee: boolean;
  lines: LineErrors[];
}

const NO_ERRORS: LineErrors = { account: false, dir: false, amount: false };

/**
 * mistakes tells, part by part, what is entered wrong (as the slim bar
 * outlines it), for the example shown whole: each of its lines against the
 * line of the form in its place.
 */
export const mistakes = (
  example: FormFill,
  form: GuideForm,
  focus: GuideFocus,
): Mistakes => ({
  payee: payeeWrong(example, form, focus),
  lines: example.lines.map((_e, i) =>
    i < form.lines.length
      ? checkLine(example, form, focus, i).wrong
      : NO_ERRORS,
  ),
});

/**
 * guide returns what to do next: first correct what is entered wrong, then
 * complete the focused line (or payee) if it is not right yet, else the
 * first line left, then a line to add, then the payee. null once the form
 * holds the example.
 */
export const guide = (
  example: FormFill,
  form: GuideForm,
  focus: GuideFocus,
): Instruction | null => {
  const assigned = assignLines(example, form.lines);

  const lineTodo = (i: number): Instruction | null => {
    const e = assigned[i];
    if (e === null) {
      return { kind: 'remove-line', line: i };
    }
    const want = example.lines[e];
    const { fix, wrong } = checkLine(example, form, focus, i);
    const another = form.lines.some((other, j) => {
      const k = assigned[j];
      return (
        j !== i && k !== null && same(other.account, example.lines[k].account)
      );
    });
    return fix ? { kind: 'line', line: i, want, fix, wrong, another } : null;
  };

  const payeeTodo = (): Instruction | null =>
    same(form.payee, example.payee)
      ? null
      : {
          kind: 'payee',
          value: example.payee,
          wrong: payeeWrong(example, form, focus),
        };

  // Something entered wrong comes first, in the order of the form.
  const payee = payeeTodo();
  if (payee?.kind === 'payee' && payee.wrong) {
    return payee;
  }
  for (let i = 0; i < form.lines.length; i++) {
    const todo = lineTodo(i);
    if (
      todo?.kind === 'line' &&
      (todo.wrong.account || todo.wrong.dir || todo.wrong.amount)
    ) {
      return todo;
    }
  }

  const next = (): Instruction | null => {
    for (let i = 0; i < form.lines.length; i++) {
      const todo = lineTodo(i);
      if (todo) {
        return todo;
      }
    }
    const left = example.lines.find((_e, j) => !assigned.includes(j));
    if (left) {
      return { kind: 'add-line', want: left };
    }
    return payeeTodo();
  };

  if (focus?.field === 'payee') {
    return payeeTodo() ?? next();
  }
  if (focus && focus.line < form.lines.length) {
    return lineTodo(focus.line) ?? next();
  }
  return next();
};
