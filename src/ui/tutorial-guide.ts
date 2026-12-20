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
 * (null: none, the form has a line too many). A line that names an account
 * of the example is for that one; each other line takes the first example
 * line left with its direction, or else the first one left.
 */
export const assignLines = (
  example: FormFill,
  lines: GuideLine[],
): (number | null)[] => {
  const taken = new Set<number>();
  const take = (found: number): number | null => {
    if (found === -1) {
      return null;
    }
    taken.add(found);
    return found;
  };
  const result: (number | null)[] = lines.map((line) =>
    take(
      example.lines.findIndex(
        (e, j) => !taken.has(j) && same(e.account, line.account),
      ),
    ),
  );
  return result.map((assigned, i) => {
    if (assigned !== null) {
      return assigned;
    }
    const sameDir = example.lines.findIndex(
      (e, j) => !taken.has(j) && e.dir === lines[i].dir,
    );
    return take(
      sameDir !== -1
        ? sameDir
        : example.lines.findIndex((_e, j) => !taken.has(j)),
    );
  });
};

/** The amount the form fills in for the example's empty one. */
export const filledInAmount = (example: FormFill): number =>
  Math.abs(
    example.lines.reduce((sum, e) => {
      const n = amountOf(e.amount);
      return Number.isNaN(n) ? sum : sum + (e.dir === 'in' ? n : -n);
    }, 0),
  );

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
    const fix: 'account' | 'dir' | 'amount' | null = !accountRight
      ? 'account'
      : !dirRight
        ? 'dir'
        : !amountRight
          ? 'amount'
          : null;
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
          wrong: form.payee.trim() !== '' && focus?.field !== 'payee',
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
