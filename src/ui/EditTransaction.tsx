import { LedgerModifier } from '../file-interface';
import {
  accountsKind,
  formatAmountInput,
  kindExplanation,
  kindName,
  nextKind,
  normalizeAmountInput,
  splitBalance,
} from '../form-utils';
import { roundCents, union } from '../generic-utils';
import { Operation } from '../modals';
import {
  EnhancedExpenseLine,
  EnhancedTransaction,
  TransactionCache,
} from '../parser';
import {
  firstOccurrenceOnOrAfter,
  lastInstanceDate,
  makeRecurId,
  nextNominalDate,
  RecurringTransaction,
  rescheduleNextDate,
  SchedulePattern,
  schedulePatternChanged,
} from '../recurring';
import {
  formatComment,
  formatTransaction,
  getAccountsForPayee,
  getMemoFromComment,
  getTotalAsNum,
  getTransactionKind,
  getTransactionLink,
  getTransactionTags,
  isRecurringTag,
  recurringInstanceId,
  recurringTagFor,
  TransactionKind,
} from '../transaction-utils';
import { LinkFormValue, LinkSelect } from './Link';
import {
  defaultRecurringValue,
  recurringDefaultsFor,
  RecurringField,
  RecurringFormValue,
  RepeatChip,
} from './Recurring';
import { TagSelect } from './Tag';
import { TextSuggest } from './TextSuggest';
import { TimedNote } from './TimedNote';
import {
  ensureVisible,
  keyboardOpen,
  onVisibleAreaChange,
  showAboveKeyboard,
} from './viewport';
import { Field, FieldArray, Form, Formik, FormikProps } from 'formik';
import { err, ok, Result } from 'neverthrow';
import { Platform } from 'obsidian';
import React from 'react';

/*
 * The add/edit transaction form. One page: amount (with the type button) and
 * date, the payee, the accounts (From, then one or more To lines), the extras
 * (tag, repeat, memo, attachment) and the buttons. Styles live in styles.css
 * under `.ledger-form`.
 *
 * Lines are kept in the order they are written to the ledger file: the "To"
 * lines first, the "From" line last (as before). The form shows From first.
 */

// The form switches to its two-column layout from this width (its own width,
// not the window's, so it works in a modal, a card or a narrow sidebar).
const WIDE_FORM_WIDTH = 520;

/**
 * calcPlaceholderExpenseLineAmount determines the amount that must be assigned
 * to each expense line that does not yet have a value in order for the sum of
 * the expense lines to balance.
 */
const calcPlaceholderExpenseLineAmount = (
  values: Values,
): Result<string, string> => {
  const linesExceptLast = values.lines.slice(0, -1);
  const numEmptyLines = linesExceptLast.filter(
    (line) => line.amount === '',
  ).length;
  const unassignedTotal = roundCents(
    linesExceptLast.reduce(
      (amount, line) =>
        line.amount === '' ? amount : amount - parseFloat(line.amount),
      parseFloat(values.total),
    ),
  );
  if (numEmptyLines === 0 && unassignedTotal !== 0) {
    return err(
      'All expense lines assigned, however amounts do not balance to 0',
    );
  }
  return ok((unassignedTotal / numEmptyLines).toFixed(2));
};

/**
 * Line is analagous to EnhancedExpenseLine, however the types are slightly
 * different to facilitate with use in the form.
 */
interface Line {
  id: number;
  account: string;
  amount: string;
  comment: string;
  reconcile: '' | '*' | '!';
  currency?: string;
}

const lineToEnhancedExpenseLine = (line: Line): EnhancedExpenseLine => ({
  account: line.account,
  dealiasedAccount: line.account,
  amount: parseFloat(line.amount),
  reconcile: line.reconcile,
  comment: line.comment.trim() || undefined,
  currency: line.currency,
});

const emptyLine = (id: number): Line => ({
  id,
  account: '',
  amount: '',
  comment: '',
  reconcile: '',
});

export interface Values {
  payee: string;
  txType: TransactionKind;
  date: string;
  total: string;
  lines: Line[];

  /**
   * tag is the (single) tag applied to this transaction, without the leading
   * `#`. An empty string means the transaction is untagged.
   */
  tag: string;

  /**
   * recurring holds the recurrence configuration. When `recurring.enabled` is
   * true the form saves a recurring transaction instead of a one-off one.
   */
  recurring: RecurringFormValue;

  /** link is the file (e.g. a receipt) linked to the transaction. */
  link: LinkFormValue;
}

interface ValueErrors {
  payee?: string;
  date?: string;
  total?: string;
  lines?: string;
}

/** DirtyReporter passes the form's unsaved-changes state up to the modal. */
const DirtyReporter: React.FC<{
  dirty: boolean;
  onChange?: (dirty: boolean) => void;
}> = ({ dirty, onChange }): null => {
  React.useEffect(() => {
    onChange?.(dirty);
  }, [dirty, onChange]);
  return null;
};

/**
 * RepeatDateFollower keeps a freshly turned-on recurrence on the transaction
 * date's day while the date changes, until the user picks a schedule of their
 * own (`follow` is then false).
 */
const RepeatDateFollower: React.FC<{
  date: string;
  recurring: RecurringFormValue;
  follow: boolean;
  onChange: (value: RecurringFormValue) => void;
}> = ({ date, recurring, follow, onChange }): null => {
  React.useEffect(() => {
    if (!follow || !recurring.enabled) {
      return;
    }
    const next = recurringDefaultsFor(date, recurring);
    if (
      next.dayOfMonth !== recurring.dayOfMonth ||
      next.weekday !== recurring.weekday
    ) {
      onChange(next);
    }
  }, [date, follow, recurring, onChange]);
  return null;
};

/** patternOf returns the schedule pattern set in the form's Repeat row. */
const patternOf = (r: RecurringFormValue): SchedulePattern => ({
  intervalCount: r.intervalCount,
  unit: r.unit,
  weekday: r.unit === 'week' ? r.weekday : undefined,
  dayOfMonth: r.unit === 'month' ? r.dayOfMonth : undefined,
});

/**
 * scheduleSettingsChanged returns true when the Repeat row no longer matches
 * the schedule: a different pattern, or Workdays turned on or off.
 */
const scheduleSettingsChanged = (
  schedule: RecurringTransaction,
  r: RecurringFormValue,
): boolean =>
  schedulePatternChanged(schedule, patternOf(r)) ||
  schedule.adjustToWorkday !== r.adjustToWorkday;

/* ---------- Icons (24x24, drawn like Obsidian's own line icons) ---------- */

const Icon: React.FC<{ size?: number; className?: string }> = ({
  size = 16,
  className,
  children,
}): JSX.Element => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

const StoreIcon = (): JSX.Element => (
  <Icon size={16}>
    <path d="M3 9h18l-1.5-5h-15z" />
    <path d="M4 9v11h16V9" />
    <path d="M9 20v-6h6v6" />
  </Icon>
);

const MemoIcon = (): JSX.Element => (
  <Icon size={14}>
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    <path d="M8 8h8" />
    <path d="M8 12h5" />
  </Icon>
);

/**
 * KindSignIcon is the −, + or ⇄ on the type button. Drawn rather than typed,
 * because the font places these characters at different heights; as icons
 * they all sit centred next to the currency symbol.
 */
const KindSignIcon: React.FC<{ kind: TransactionKind }> = ({
  kind,
}): JSX.Element => (
  <svg
    className="ledger-kind-sign"
    width="12"
    height="12"
    viewBox="0 0 12 12"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {kind === 'expense' ? <path d="M2 6h8" /> : null}
    {kind === 'income' ? <path d="M2 6h8M6 2v8" /> : null}
    {kind === 'transfer' ? (
      <path d="M2 4h8M8 2l2 2-2 2M10 8H2M4 6 2 8l2 2" />
    ) : null}
  </svg>
);

const PlusIcon = (): JSX.Element => (
  <Icon size={14}>
    <path d="M5 12h14" />
    <path d="M12 5v14" />
  </Icon>
);

const CloseIcon = (): JSX.Element => (
  <Icon size={14}>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </Icon>
);

const TrashIcon = (): JSX.Element => (
  <Icon size={15}>
    <path d="M3 6h18" />
    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
  </Icon>
);

/* ---------- Small inputs ---------- */

/**
 * AmountInput is a plain text field for money: it opens the decimal keypad on
 * phones, accepts a decimal comma and tidies the value to two decimals when it
 * loses focus.
 */
const AmountInput: React.FC<{
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  // Called for Enter (without Ctrl/Cmd) instead of submitting the form.
  onEnter?: () => void;
}> = (props): JSX.Element => (
  <input
    ref={props.inputRef}
    type="text"
    inputMode="decimal"
    enterKeyHint="next"
    autoComplete="off"
    className={`ledger-num${props.className ? ` ${props.className}` : ''}`}
    value={props.value}
    placeholder={props.placeholder}
    aria-label={props.ariaLabel}
    onChange={(e) => props.onChange(normalizeAmountInput(e.target.value))}
    onBlur={() => props.onChange(formatAmountInput(props.value))}
    onKeyDown={(e) => {
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && props.onEnter) {
        e.preventDefault();
        props.onEnter();
      }
    }}
  />
);

const saveShortcut = Platform.isMacOS ? '⌘↵' : 'Ctrl+Enter';

/** isAmount returns true for a value the amount fields accept as a number. */
const isAmount = (value: string): boolean =>
  value.trim() !== '' && !Number.isNaN(parseFloat(value));

/**
 * focusSoon focuses an element once the current key press has been handled
 * and the form has re-rendered (see TextSuggest's onEnter). The element is
 * looked up only then, as a picked payee can replace the account lines.
 */
const focusSoon = (target: () => HTMLElement | null | undefined): void => {
  window.setTimeout(() => target()?.focus(), 0);
};

export const EditTransaction: React.FC<{
  currencySymbol: string;
  initialState: EnhancedTransaction;
  initialRecurring?: RecurringTransaction;
  operation: Operation;
  updater: LedgerModifier;
  txCache: TransactionCache;
  // 'modal' when shown in the Add to Ledger window, 'inline' when it opens
  // inside a card of the dashboard lists.
  variant?: 'modal' | 'inline';
  // Told whenever the form gains or loses unsaved changes.
  onDirtyChange?: (dirty: boolean) => void;
  // Called once the transaction was saved or deleted.
  close: () => void;
  // Called for Cancel (and Escape in the inline form). The owner decides
  // whether to ask about unsaved changes first.
  onCancel: () => void;
  // Focus the amount field when the form opens.
  autoFocus?: boolean;
}> = (props): JSX.Element => {
  const variant = props.variant ?? 'modal';
  const { accountType } = props.txCache;

  // When editing an existing recurring transaction the form is pre-filled from
  // it rather than from a regular transaction.
  const recurringEdit = props.initialRecurring;
  const isNew = props.operation === 'new' && !recurringEdit;

  // When editing a transaction that was generated from a schedule, look up that
  // schedule so its settings can be edited from the same form (and so saving
  // updates the schedule in place rather than creating a duplicate).
  const instanceScheduleId = !recurringEdit
    ? recurringInstanceId(props.initialState)
    : undefined;
  const linkedRecurring = instanceScheduleId
    ? props.txCache.recurringTransactions.find(
        (rt) => rt.id === instanceScheduleId,
      )
    : undefined;

  // The schedule that pre-fills the recurrence controls: either one opened
  // directly from the recurring list, or the one linked to the instance being
  // edited.
  const recurringSource = recurringEdit ?? linkedRecurring;

  // The recurring marker tag that links an in-place transaction to its
  // schedule. Reuse the linked schedule's id when there is one, otherwise mint a
  // new id so a brand new schedule and the transaction tag agree. Held in a ref
  // so it stays stable across renders.
  const recurIdRef = React.useRef<string>(
    recurringSource?.id ?? instanceScheduleId ?? makeRecurId(),
  );

  // Recurring marker tags already on the transaction. A save without Repeat
  // keeps them (e.g. the marker of a schedule that was deleted), except when
  // Repeat was turned off on an instance of a schedule: that detaches the
  // transaction (see the non-recurring save below).
  const preservedRecurringTags = getTransactionTags(props.initialState).filter(
    isRecurringTag,
  );
  // The file the transaction linked to when the form opened.
  const oldLink =
    props.operation === 'modify' && !recurringEdit
      ? getTransactionLink(props.initialState)
      : undefined;

  // When editing a recurring transaction, present it to the rest of the form as
  // if it were a regular transaction so the existing pre-fill logic applies.
  const effectiveInitial: EnhancedTransaction = recurringEdit
    ? {
        type: 'tx',
        blockLine: -1,
        block: { firstLine: -1, lastLine: -1, block: '' },
        value: {
          date: recurringEdit.nextDate,
          payee: recurringEdit.payee,
          comment: recurringEdit.comment,
          expenselines: recurringEdit.expenselines,
        },
      }
    : props.initialState;

  const initialKind: TransactionKind = isNew
    ? 'expense'
    : getTransactionKind(effectiveInitial, accountType);

  const initialLines: Line[] = isNew
    ? [emptyLine(0), emptyLine(1)]
    : effectiveInitial.value.expenselines
        .filter((line): line is EnhancedExpenseLine => 'account' in line)
        .map((line, i): Line => ({
          id: i,
          account: line.account,
          amount: line.amount.toFixed(2),
          comment: line.comment || '',
          reconcile: line.reconcile,
          currency: line.currency,
        }));

  const initialValues: Values = {
    payee: isNew ? '' : effectiveInitial.value.payee,
    // An existing transaction opens with its type (as shown by the list's
    // color coding) selected.
    txType: initialKind,
    date: isNew
      ? window.moment().format('YYYY-MM-DD')
      : window.moment(effectiveInitial.value.date).format('YYYY-MM-DD'),
    total: isNew ? '' : getTotalAsNum(effectiveInitial).toFixed(2),
    tag: isNew
      ? ''
      : getTransactionTags(effectiveInitial).filter(
          (t) => !isRecurringTag(t),
        )[0] || '',
    recurring: recurringSource
      ? {
          enabled: true,
          intervalCount: recurringSource.intervalCount,
          unit: recurringSource.unit,
          weekday: recurringSource.weekday ?? 1,
          dayOfMonth: recurringSource.dayOfMonth ?? 1,
          adjustToWorkday: recurringSource.adjustToWorkday,
        }
      : defaultRecurringValue,
    // A clone does not copy the original's linked file.
    link: {
      path:
        props.operation === 'modify'
          ? (getTransactionLink(effectiveInitial) ?? '')
          : '',
    },
    lines: initialLines,
  };

  /* ----- Type: what the user chose vs. what the accounts make it ----- */

  // The type the user last chose with the type button. The button shows the
  // type the accounts make the transaction once they are all filled in; when
  // that differs from this choice a short note explains why.
  const [intent, setIntent] = React.useState<TransactionKind>(initialKind);
  // Bumped whenever the type changes by itself, to replay the highlight.
  const [pulse, setPulse] = React.useState(0);
  // Whether the user typed or picked an account themselves. Until then the
  // accounts belong to autofill and follow the payee and the type.
  const accountsTouched = React.useRef(!isNew);
  // Tracks the payee and type the accounts were last auto-filled for, so that
  // simply re-focusing the payee field does not clobber anything.
  const lastAutofill = React.useRef<string>('');
  // Whether the memo rows are shown under every To line (the Memo chip
  // toggles this). Lines that have a memo always show theirs.
  const [memosOpen, setMemosOpen] = React.useState(false);
  // Counts the changes to the schedule made while editing one of its
  // transactions, to show the note that saving updates the schedule.
  const [scheduleEdits, setScheduleEdits] = React.useState(0);
  // True while a recurrence that was just turned on still follows the date
  // field (see RepeatDateFollower).
  const repeatFollowsDate = React.useRef(false);
  // Lines whose memo row stays visible while the form is open, so clearing a
  // memo while typing does not hide its field. Reset when memos are hidden.
  const [memoShown, setMemoShown] = React.useState<Set<number>>(
    () =>
      new Set(initialLines.filter((l) => l.comment !== '').map((l) => l.id)),
  );
  const showMemo = (line: Line): boolean =>
    memosOpen || memoShown.has(line.id) || line.comment !== '';

  // In the Add window on a phone or tablet the free space is above the form:
  // suggestion lists open upwards there and the buttons stay pinned above
  // the keyboard.
  const inSheet =
    variant === 'modal' && activeDocument.body.classList.contains('is-mobile');
  // The line whose account field should get focus after it was added.
  const [focusLineId, setFocusLineId] = React.useState<number | null>(null);
  const lineInputs = React.useRef(new Map<number, HTMLInputElement>());
  // The amount fields of a split's To lines, by line id.
  const lineAmountInputs = React.useRef(new Map<number, HTMLInputElement>());
  const amountRef = React.useRef<HTMLInputElement | null>(null);
  const payeeRef = React.useRef<HTMLInputElement | null>(null);
  const fromRef = React.useRef<HTMLInputElement | null>(null);
  const submitRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (focusLineId !== null) {
      lineInputs.current.get(focusLineId)?.focus();
      setFocusLineId(null);
    }
  }, [focusLineId]);

  React.useEffect(() => {
    if (props.autoFocus) {
      // Wait for the modal/card to be laid out before focusing.
      window.setTimeout(() => amountRef.current?.focus(), 50);
    }
  }, []);

  /* ----- Layout: two columns when the form itself is wide enough ----- */

  const rootRef = React.useRef<HTMLDivElement>(null);
  const [wide, setWide] = React.useState(false);
  React.useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    const update = (): void => setWide(root.clientWidth >= WIDE_FORM_WIDTH);
    update();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(update);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  /* ----- Keyboard: keep the focused field above the on-screen keyboard ----- */

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    // The card this form is edited in, inside a list (none in the Add window).
    const card = root.closest<HTMLElement>('.ledger-card');
    const reveal = (): void => {
      const active = activeDocument.activeElement as HTMLElement | null;
      if (!active || !root.contains(active)) {
        return;
      }
      const target = active.closest<HTMLElement>('.ledger-field') ?? active;
      // While the keyboard is up, a card edited in a list moves as a whole to
      // just above it, so the rest of the form and its buttons show.
      if (card && keyboardOpen()) {
        showAboveKeyboard(card, target);
        return;
      }
      // In the sheet the suggestions open upwards and the buttons are pinned
      // at the bottom, so only keep the field clear of the buttons. Elsewhere
      // leave room for the suggestion list under the fields that have one.
      const actions = root.querySelector<HTMLElement>('.ledger-form-actions');
      const reserve = inSheet
        ? (actions?.offsetHeight ?? 0)
        : active.closest('.ledger-suggest-input')
          ? 140
          : 0;
      ensureVisible(target, reserve);
    };
    const onFocusIn = (): void => {
      // Once now and once more after the keyboard has finished opening.
      window.setTimeout(reveal, 60);
      window.setTimeout(reveal, 400);
    };
    root.addEventListener('focusin', onFocusIn);
    const stop = onVisibleAreaChange(reveal);
    return () => {
      root.removeEventListener('focusin', onFocusIn);
      stop();
    };
  }, []);

  /* ----- Autofill ----- */

  /**
   * autofillAccounts fills the accounts from the most recent transaction with
   * the same payee and type. Only for new transactions, and only as long as
   * the user has not chosen accounts themselves. With no match, accounts that
   * came from an earlier autofill are cleared again.
   */
  const autofillAccounts = (
    formik: FormikProps<Values>,
    payee: string,
    kind: TransactionKind,
  ): void => {
    if (!isNew || accountsTouched.current || payee === '') {
      return;
    }
    const key = `${kind}\u0000${payee}`;
    if (key === lastAutofill.current) {
      return;
    }
    const hadAutofill = lastAutofill.current !== '';
    lastAutofill.current = key;

    const accounts = getAccountsForPayee(props.txCache.transactions, payee, {
      kind,
      accountType,
    });
    if (accounts.length === 0) {
      if (hadAutofill) {
        formik.setFieldValue(
          'lines',
          formik.values.lines.length > 2
            ? [emptyLine(0), emptyLine(1)]
            : formik.values.lines.map((l) => ({ ...l, account: '' })),
        );
      }
      return;
    }
    // Always keep at least two lines, and create extra lines if the payee was
    // previously used with more than two accounts.
    const count = Math.max(accounts.length, 2);
    formik.setFieldValue(
      'lines',
      Array.from({ length: count }, (_unused, idx): Line => ({
        ...emptyLine(idx),
        account: accounts[idx] || '',
      })),
    );
  };

  /* ----- Suggestions ----- */

  const assetsAndLiabilities = union(
    props.txCache.assetAccounts,
    props.txCache.liabilityAccounts,
  );
  // Liabilities are suggested alongside expense and income accounts so that,
  // for example, paying down a credit card or recording a refund can be entered
  // directly into the expense/income field.
  const expensesAndLiabilities = union(
    props.txCache.expenseAccounts,
    props.txCache.liabilityAccounts,
  );
  const incomeAndLiabilities = union(
    props.txCache.incomeAccounts,
    props.txCache.liabilityAccounts,
  );

  /**
   * accountSuggestions returns the accounts to suggest first for a line (those
   * that fit the type) and the heading for them. Every other account follows
   * under "Other accounts", so nothing is ever hidden.
   */
  const accountSuggestions = (
    kind: TransactionKind,
    isFrom: boolean,
    isSplit: boolean,
  ): { primary: string[]; label: string } => {
    if (isSplit) {
      return { primary: props.txCache.accounts, label: 'Accounts' };
    }
    const own = { primary: assetsAndLiabilities, label: 'Your accounts' };
    let pick = own;
    if (kind === 'expense' && !isFrom) {
      pick = { primary: expensesAndLiabilities, label: 'Expense accounts' };
    } else if (kind === 'income' && isFrom) {
      pick = { primary: incomeAndLiabilities, label: 'Income accounts' };
    }
    // If no accounts could be categorized (e.g. account types are not
    // declared and the prefixes in the settings do not match), suggest all.
    return pick.primary.length > 0
      ? pick
      : { primary: props.txCache.accounts, label: 'Accounts' };
  };

  const accountPlaceholder = (
    kind: TransactionKind,
    isFrom: boolean,
  ): string => {
    if (kind === 'expense') {
      return isFrom ? 'Paid from' : 'Expense account';
    }
    if (kind === 'income') {
      return isFrom ? 'Income account' : 'Paid into';
    }
    return isFrom ? 'From account' : 'To account';
  };

  /* ----- Buttons ----- */

  // Editing an existing transaction or schedule offers a Delete button (the
  // lists themselves have no delete buttons). The user confirms first; the form
  // only closes once the deletion is confirmed.
  const canDelete =
    props.operation === 'modify' &&
    (!!recurringEdit || props.initialState.block.firstLine >= 0);
  const deleteButton = canDelete ? (
    <button
      type="button"
      className="ledger-form-delete"
      aria-label="Delete"
      title="Delete"
      onClick={() => {
        if (recurringEdit) {
          props.updater.promptDeleteRecurring(recurringEdit, props.close);
        } else {
          props.updater.promptDeleteTransaction(
            props.initialState,
            props.close,
          );
        }
      }}
    >
      <TrashIcon />
      <span>Delete</span>
    </button>
  ) : null;

  /** addToLine adds another To line (above the From line) and focuses it. */
  const addToLine = (formik: FormikProps<Values>): void => {
    const lines = formik.values.lines;
    const id = lines.reduce((max, line) => Math.max(max, line.id), -1) + 1;
    // Turning a plain transaction into a split: both To lines start without
    // an amount, so they share the total until one is typed in.
    const toLines =
      lines.length === 2 ? [{ ...lines[0], amount: '' }] : lines.slice(0, -1);
    const next = [...toLines, emptyLine(id), lines[lines.length - 1]];
    formik.setFieldValue('lines', next);
    setFocusLineId(id);
  };

  // A brand new transfer may leave the payee empty: it is then named after the
  // accounts ("Checking to Savings"). Existing transactions keep their payee.
  const payeeRequired = (kind: TransactionKind): boolean =>
    !(isNew && kind === 'transfer');

  return (
    <div
      ref={rootRef}
      className={`ledger-form ledger-form-${variant}${wide ? ' is-wide' : ''}`}
    >
      {variant === 'modal' ? (
        <h3 className="ledger-form-title">
          {recurringEdit
            ? 'Edit recurring transaction'
            : props.operation === 'modify'
              ? 'Edit transaction'
              : 'Add to ledger'}
        </h3>
      ) : null}

      <Formik
        initialValues={initialValues}
        validateOnChange={true}
        validateOnBlur={false}
        validate={(values) => {
          const errors: ValueErrors = {};

          if (values.date === '') {
            errors.date = 'Choose a date.';
          }
          if (values.total === '' || Number.isNaN(parseFloat(values.total))) {
            errors.total = 'Enter the amount.';
          }
          if (payeeRequired(values.txType) && values.payee.trim() === '') {
            errors.payee = 'Enter who the payment was to or from.';
          }
          if (values.lines.some((line) => line.account.trim() === '')) {
            errors.lines = 'Choose an account for every line.';
          } else if (values.lines.length > 2 && !errors.total) {
            const balance = splitBalance(
              values.total,
              values.lines.slice(0, -1).map((l) => l.amount),
            );
            if (balance.state === 'over') {
              errors.lines = `The split adds up to ${props.currencySymbol}${balance.diff.toFixed(2)} more than the total.`;
            } else if (balance.state === 'left') {
              errors.lines = `${props.currencySymbol}${balance.diff.toFixed(2)} of the total is not assigned to an account yet.`;
            } else if (balance.state === 'invalid') {
              errors.lines = 'Check the amounts of the split.';
            }
          }
          return errors;
        }}
        onSubmit={async (submitted) => {
          // Work on a copy: the amounts are completed for saving only.
          const values: Values = {
            ...submitted,
            lines: submitted.lines.map((l) => ({ ...l })),
          };
          const total = parseFloat(values.total);
          const toLines = values.lines.slice(0, -1);
          const fromLine = values.lines[values.lines.length - 1];
          fromLine.amount = (-total).toFixed(2);
          if (toLines.length === 1) {
            // Without a split the single To line gets the whole amount.
            toLines[0].amount = total.toFixed(2);
          } else if (toLines.some((line) => line.amount === '')) {
            // Lines without an amount share what is left.
            calcPlaceholderExpenseLineAmount(values).map((amount) => {
              toLines.forEach((line) => {
                if (line.amount === '') {
                  line.amount = amount;
                }
              });
            });
          }

          let localPayee = values.payee.trim();
          if (values.txType === 'transfer' && localPayee === '') {
            const accountNames = values.lines.map((line) =>
              line.account.split(':').last(),
            );
            const to = accountNames.slice(0, -1).join(' and ');
            const from = accountNames.last();
            localPayee = `${from} to ${to}`;
          }

          // A file picked from the device is only written to the vault now, so
          // cancelling the form never leaves an orphaned attachment behind.
          const link = values.link.pendingFile
            ? await props.updater.saveAttachment(
                values.link.pendingFile,
                values.date,
                localPayee,
              )
            : values.link.path;

          // Once saved, offer to trash the previously linked file if the link
          // was removed or replaced (and nothing else links to it).
          const done = (): void => {
            props.close();
            if (oldLink && oldLink !== link) {
              props.updater.promptTrashUnusedLink(oldLink, props.initialState);
            }
          };

          const memo = getMemoFromComment(effectiveInitial.value.comment);
          const userTags = values.tag ? [values.tag] : [];

          const expenselines = values.lines.map((line) =>
            lineToEnhancedExpenseLine(line),
          );

          // When the recurrence toggle is on, save a recurring transaction.
          if (values.recurring.enabled) {
            const period = patternOf(values.recurring);
            const recurId = recurIdRef.current;

            // Whether the recurrence pattern differs from the schedule this form
            // started from (used to decide if the next date must be recomputed).
            const patternChanged = recurringSource
              ? schedulePatternChanged(recurringSource, period)
              : true;

            const todayISO = window.moment().format('YYYY-MM-DD');

            // --- Editing a schedule directly from the recurring table. ---
            // Changing the schedule itself moves the next occurrence onto the
            // nearest date of the new pattern (see rescheduleNextDate); editing
            // only the date field keeps it as an explicit one-off override.
            if (recurringEdit) {
              const nextDate = patternChanged
                ? rescheduleNextDate(values.date, period, {
                    todayISO,
                    lastInstanceISO: lastInstanceDate(
                      props.txCache.transactions,
                      recurId,
                    ),
                  })
                : values.date;
              const rt: RecurringTransaction = {
                id: recurId,
                ...period,
                nextDate,
                endDate: recurringEdit.endDate,
                adjustToWorkday: values.recurring.adjustToWorkday,
                payee: localPayee,
                comment: formatComment(memo, userTags),
                expenselines,
                block: recurringEdit.block,
              };
              void props.updater.saveRecurring(rt).then(done);
              return;
            }

            // The in-place transaction keeps (or gains) the recurring marker tag
            // that links it to its schedule. The same string is written for both
            // remaining modify cases below.
            const markerComment = formatComment(
              memo,
              [...userTags, recurringTagFor(recurId)],
              link,
            );
            const inPlaceTx: EnhancedTransaction = {
              ...props.initialState,
              value: {
                ...props.initialState.value,
                payee: localPayee,
                date: values.date,
                expenselines,
                comment: markerComment,
              },
            };
            const txStr = formatTransaction(inPlaceTx, props.currencySymbol);

            // --- Editing a transaction that is already an instance of a
            // schedule. --- Edits to the transaction stay on that transaction
            // only. The schedule is left untouched unless its settings (pattern
            // or Workdays) were changed here, in which case only those (and
            // the resulting next date) are updated — never the schedule's own
            // payee, amounts or memo.
            if (props.operation === 'modify' && linkedRecurring) {
              if (scheduleSettingsChanged(linkedRecurring, values.recurring)) {
                // The instance being edited counts with its new date, since
                // it is saved together with the schedule.
                const otherInstances = lastInstanceDate(
                  props.txCache.transactions,
                  recurId,
                  props.initialState,
                );
                const lastInstanceISO =
                  otherInstances && otherInstances > values.date
                    ? otherInstances
                    : values.date;
                const updatedSchedule: RecurringTransaction = {
                  ...linkedRecurring,
                  ...period,
                  adjustToWorkday: values.recurring.adjustToWorkday,
                  // Only a new pattern moves the next date; turning Workdays
                  // on or off keeps it.
                  nextDate: patternChanged
                    ? rescheduleNextDate(linkedRecurring.nextDate, period, {
                        todayISO,
                        lastInstanceISO,
                      })
                    : linkedRecurring.nextDate,
                };
                void props.updater
                  .makeTransactionRecurring(
                    props.initialState,
                    txStr,
                    updatedSchedule,
                  )
                  .then(done);
              } else {
                void props.updater
                  .updateTransaction(props.initialState, txStr)
                  .then(done);
              }
              return;
            }

            // --- Turning an existing (non-recurring) transaction into a
            // recurring one. --- Tag it in place and create a schedule derived
            // from it, rather than appending a duplicate transaction.
            if (props.operation === 'modify') {
              const rt: RecurringTransaction = {
                id: recurId,
                ...period,
                nextDate: firstOccurrenceOnOrAfter(values.date, period),
                endDate: undefined,
                adjustToWorkday: values.recurring.adjustToWorkday,
                payee: localPayee,
                comment: formatComment(memo, userTags),
                expenselines,
              };
              // The transaction we just tagged is the occurrence for its date, so
              // advance the schedule past it.
              const scheduleToSave = {
                ...rt,
                nextDate:
                  rt.nextDate === values.date
                    ? nextNominalDate(rt)
                    : rt.nextDate,
              };
              void props.updater
                .makeTransactionRecurring(
                  props.initialState,
                  txStr,
                  scheduleToSave,
                )
                .then(done);
              return;
            }

            // --- A brand new (or cloned) recurring transaction. --- Add a first
            // occurrence immediately and save the schedule.
            const rt: RecurringTransaction = {
              id: recurId,
              ...period,
              nextDate: firstOccurrenceOnOrAfter(values.date, period),
              endDate: undefined,
              adjustToWorkday: values.recurring.adjustToWorkday,
              payee: localPayee,
              comment: formatComment(memo, userTags),
              expenselines,
            };
            void props.updater.createRecurring(rt, values.date, link).then(done);
            return;
          }

          // A schedule from the recurring list, saved with Repeat off: delete
          // the schedule. It has no transaction line to update.
          if (recurringEdit) {
            void props.updater.deleteRecurring(recurringEdit).then(done);
            return;
          }

          // Non-recurring save. An instance of a schedule opens with Repeat on,
          // so getting here with one means Repeat was turned off: drop its
          // marker, making it a one-off, while the schedule carries on. Other
          // transactions keep whatever marker they have.
          const comment = formatComment(
            memo,
            [...userTags, ...(linkedRecurring ? [] : preservedRecurringTags)],
            link,
          );

          // This tx is not fully valid because we are not specifying a valid block.
          // It's only complete enough that we can format it into a string.
          const newTx: EnhancedTransaction = {
            blockLine: -1,
            block: {
              firstLine: -1,
              lastLine: -1,
              block: '',
            },
            type: 'tx',
            value: {
              payee: localPayee,
              // The date input provides an ISO 8601 date (YYYY-MM-DD), which is
              // written verbatim, matching recurring instances and the parser.
              date: values.date,
              expenselines,
              check: effectiveInitial.value.check,
              comment,
            },
          };

          const txStr = formatTransaction(newTx, props.currencySymbol);

          switch (props.operation) {
            case 'new':
            case 'clone':
              void props.updater.appendLedger(txStr).then(done);
              break;
            case 'modify':
              void props.updater
                .updateTransaction(props.initialState, txStr)
                .then(done);
              break;
          }
        }}
      >
        {(formik) => {
          const { values } = formik;
          const setRecurring = (recurring: RecurringFormValue): void => {
            formik.setFieldValue('recurring', recurring);
          };
          const lines = values.lines;
          const fromIndex = lines.length - 1;
          const toCount = lines.length - 1;
          const multi = toCount > 1;
          const accounts = lines.map((l) => l.account);
          const derived = accountsKind(accounts, accountType);
          const showErrors = formik.submitCount > 0;
          const errors = formik.errors as ValueErrors;
          const firstError =
            errors.total || errors.payee || errors.lines || errors.date;

          const kindNote =
            derived && derived !== intent
              ? kindExplanation(accounts, derived, accountType)
              : undefined;

          const balance = multi
            ? splitBalance(
                values.total,
                lines.slice(0, -1).map((l) => l.amount),
              )
            : undefined;

          const placeholderAmount = multi
            ? calcPlaceholderExpenseLineAmount(values).unwrapOr('')
            : '';

          const setKind = (kind: TransactionKind, byUser: boolean): void => {
            if (kind !== values.txType) {
              formik.setFieldValue('txType', kind);
              if (!byUser) {
                setPulse((p) => p + 1);
              }
            }
          };

          /*
           * Enter moves on once the field holds a valid value: amount, payee,
           * From, each To line (and its amount in a split), then the Add/Save
           * button. With an invalid value it stays put.
           */
          const afterToLine = (index: number): void => {
            const next = lines[index + 1];
            focusSoon(() =>
              index + 1 < toCount
                ? lineInputs.current.get(next.id)
                : submitRef.current,
            );
          };
          const enterOnAccount = (
            index: number,
            isFrom: boolean,
            value: string,
          ): void => {
            if (value.trim() === '') {
              return;
            }
            if (isFrom) {
              focusSoon(() => lineInputs.current.get(lines[0].id));
            } else if (multi) {
              focusSoon(() => lineAmountInputs.current.get(lines[index].id));
            } else {
              afterToLine(index);
            }
          };

          const accountField = (
            index: number,
            isFrom: boolean,
          ): JSX.Element => {
            const sugg = accountSuggestions(
              values.txType,
              isFrom,
              multi && !isFrom,
            );
            const line = lines[index];
            return (
              <Field
                name={`lines.${index}.account`}
                component={TextSuggest}
                className="ledger-grow"
                placeholder={accountPlaceholder(values.txType, isFrom)}
                ariaLabel={isFrom ? 'From account' : 'To account'}
                suggestions={sugg.primary}
                otherSuggestions={props.txCache.accounts}
                usage={props.txCache.accountUsage}
                groupLabels={[sugg.label, 'Other accounts']}
                inputRef={(el: HTMLInputElement | null) => {
                  if (el) {
                    lineInputs.current.set(line.id, el);
                  } else {
                    lineInputs.current.delete(line.id);
                  }
                  if (isFrom) {
                    fromRef.current = el;
                  }
                }}
                onEnter={(value: string) =>
                  enterOnAccount(index, isFrom, value)
                }
                onSelectValue={(value: string) => {
                  if (value !== line.account) {
                    accountsTouched.current = true;
                  }
                  // The type follows the accounts once they are complete.
                  const nextAccounts = accounts.map((a, i) =>
                    i === index ? value : a,
                  );
                  const kind = accountsKind(nextAccounts, accountType);
                  if (kind) {
                    setKind(kind, false);
                  }
                }}
                preferAbove={inSheet}
              />
            );
          };

          const memoRow = (index: number): JSX.Element => (
            <div className="ledger-field ledger-memo">
              <span className="ledger-pre" aria-hidden="true">
                ↳
              </span>
              <input
                type="text"
                autoComplete="off"
                enterKeyHint="next"
                aria-label={`Memo for ${lines[index].account || 'this account'}`}
                placeholder={`Memo${
                  lines[index].account
                    ? ` for ${lines[index].account.split(':').last()}`
                    : ''
                }`}
                value={lines[index].comment}
                onChange={(e) =>
                  formik.setFieldValue(`lines.${index}.comment`, e.target.value)
                }
              />
            </div>
          );

          const hasError = (key: keyof ValueErrors): string =>
            showErrors && errors[key] ? ' has-error' : '';

          return (
            <Form
              className={`ledger-form-grid${multi ? ' is-multi' : ''}`}
              onKeyDown={(e) => {
                // Ctrl/Cmd+Enter saves from any field. Blurring first commits
                // what is typed into a suggest field; the save then waits for
                // that to reach the form's values.
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  (activeDocument.activeElement as HTMLElement | null)?.blur();
                  window.setTimeout(() => {
                    void formik.submitForm();
                  }, 0);
                }
                // Escape in the inline form is handled by its card (InlineForm),
                // so it also works while no field has the focus.
              }}
            >
              <DirtyReporter
                dirty={formik.dirty}
                onChange={props.onDirtyChange}
              />

              {/* Row 1: type + amount, date. */}
              <div className="ledger-form-row ledger-form-amount-row">
                <div
                  // Two classes with the same animation, so each change of
                  // the type restarts the highlight without re-creating the
                  // field (which would take the focus away).
                  className={`ledger-field ledger-amount ledger-kind-${values.txType}${
                    pulse > 0 ? ` is-auto-${pulse % 2}` : ''
                  }${hasError('total')}`}
                >
                  <button
                    type="button"
                    className="ledger-kind-btn"
                    title={`${kindName(values.txType)}: tap to switch between expense, income and transfer`}
                    aria-label={`${kindName(values.txType)}. Switch type`}
                    onClick={() => {
                      const next = nextKind(intent);
                      setIntent(next);
                      autofillAccounts(formik, values.payee, next);
                      // With complete accounts the type stays what they make
                      // it; the note then says why.
                      const fixed = accountsTouched.current
                        ? accountsKind(accounts, accountType)
                        : undefined;
                      if (fixed && fixed !== next) {
                        setPulse((p) => p + 1);
                        setKind(fixed, false);
                      } else {
                        setKind(next, true);
                      }
                    }}
                  >
                    <KindSignIcon kind={values.txType} />
                    <span className="ledger-kind-currency">
                      {props.currencySymbol}
                    </span>
                  </button>
                  <AmountInput
                    inputRef={amountRef}
                    className="ledger-total"
                    ariaLabel="Amount"
                    placeholder="0.00"
                    value={values.total}
                    onChange={(v) => formik.setFieldValue('total', v)}
                    onEnter={() => {
                      if (isAmount(values.total)) {
                        focusSoon(() => payeeRef.current);
                      }
                    }}
                  />
                </div>
                <div className={`ledger-field ledger-date${hasError('date')}`}>
                  <Field type="date" name="date" aria-label="Date" />
                </div>
              </div>

              {/* Row 2: payee, the "title" of the transaction. */}
              <div className={`ledger-field ledger-payee${hasError('payee')}`}>
                <span className="ledger-payee-icon" aria-hidden="true">
                  <StoreIcon />
                </span>
                <Field
                  name="payee"
                  component={TextSuggest}
                  className="ledger-grow"
                  placeholder={
                    payeeRequired(values.txType)
                      ? 'Payee'
                      : 'Payee (optional for transfers)'
                  }
                  ariaLabel="Payee"
                  preferAbove={inSheet}
                  suggestions={props.txCache.payees}
                  usage={props.txCache.payeeUsage}
                  newValueLabel="New payee"
                  onSelectValue={(payee: string) =>
                    autofillAccounts(formik, payee.trim(), intent)
                  }
                  inputRef={(el: HTMLInputElement | null) => {
                    payeeRef.current = el;
                  }}
                  onEnter={(payee: string) => {
                    if (
                      payee.trim() !== '' ||
                      !payeeRequired(values.txType)
                    ) {
                      focusSoon(() => fromRef.current);
                    }
                  }}
                />
              </div>

              {/* Row 3: From, then one or more To lines. */}
              <FieldArray name="lines">
                {(arrayHelpers) => (
                  <div
                    className={`ledger-accounts${multi ? ' is-multi' : ''}${hasError('lines')}`}
                  >
                    <div className="ledger-accounts-from">
                      <div className="ledger-field ledger-line">
                        <span className="ledger-pre">From</span>
                        {accountField(fromIndex, true)}
                      </div>
                      {memoShown.has(lines[fromIndex].id) ||
                      lines[fromIndex].comment !== ''
                        ? memoRow(fromIndex)
                        : null}
                    </div>
                    <div className="ledger-accounts-to">
                      {lines.slice(0, -1).map((line, i) => (
                        <div className="ledger-line-group" key={line.id}>
                          <div className="ledger-line-row">
                            <div className="ledger-field ledger-line">
                              <span className="ledger-pre">
                                {i === 0 ? 'To' : ''}
                              </span>
                              {accountField(i, false)}
                            </div>
                            {multi ? (
                              <>
                                <div className="ledger-field ledger-line-amount">
                                  <AmountInput
                                    ariaLabel={`Amount for ${line.account || 'this account'}`}
                                    placeholder={placeholderAmount}
                                    value={line.amount}
                                    onChange={(v) =>
                                      formik.setFieldValue(
                                        `lines.${i}.amount`,
                                        v,
                                      )
                                    }
                                    inputRef={(el) => {
                                      if (el) {
                                        lineAmountInputs.current.set(
                                          line.id,
                                          el,
                                        );
                                      } else {
                                        lineAmountInputs.current.delete(
                                          line.id,
                                        );
                                      }
                                    }}
                                    // Left empty, the line shares what is
                                    // left of the total.
                                    onEnter={() => {
                                      if (
                                        line.amount === '' ||
                                        isAmount(line.amount)
                                      ) {
                                        afterToLine(i);
                                      }
                                    }}
                                  />
                                </div>
                                <button
                                  type="button"
                                  className="ledger-line-remove"
                                  aria-label={`Remove ${line.account || 'this line'}`}
                                  title="Remove this account"
                                  onClick={() => arrayHelpers.remove(i)}
                                >
                                  <CloseIcon />
                                </button>
                              </>
                            ) : null}
                          </div>
                          {showMemo(line) ? memoRow(i) : null}
                        </div>
                      ))}
                      {/* Splitting always works the same way: add another
                          account here. The balance shows once there are
                          several. */}
                      <div className="ledger-addrow">
                        <button
                          type="button"
                          className="ledger-link-btn"
                          onClick={() => addToLine(formik)}
                        >
                          <PlusIcon />
                          Add account
                        </button>
                        {balance ? (
                          <span
                            className={`ledger-balance is-${balance.state}`}
                          >
                            {balance.state === 'balanced'
                              ? 'balanced ✓'
                              : balance.state === 'left'
                                ? `${props.currencySymbol}${balance.diff.toFixed(2)} left`
                                : balance.state === 'over'
                                  ? `${props.currencySymbol}${balance.diff.toFixed(2)} over`
                                  : ''}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                )}
              </FieldArray>

              {/* Shown for a few seconds whenever the accounts overrule
                  the chosen type (again). */}
              <TimedNote text={kindNote} trigger={pulse} />

              {values.recurring.enabled ? (
                <RecurringField
                  value={values.recurring}
                  onChange={(recurring) => {
                    repeatFollowsDate.current = false;
                    if (linkedRecurring) {
                      setScheduleEdits((n) => n + 1);
                    }
                    formik.setFieldValue('recurring', recurring);
                  }}
                />
              ) : null}
              {/* On a transaction from a schedule, a changed schedule is
                  saved to the schedule itself, not just this transaction. */}
              <TimedNote
                text={
                  linkedRecurring &&
                  values.recurring.enabled &&
                  scheduleEdits > 0 &&
                  scheduleSettingsChanged(linkedRecurring, values.recurring)
                    ? 'After saving future transactions will follow the new schedule.'
                    : undefined
                }
                trigger={scheduleEdits}
              />
              {/* A schedule opened from the recurring list is deleted when it
                  is saved with Repeat off. */}
              <TimedNote
                text={
                  recurringEdit && !values.recurring.enabled
                    ? 'Saving without a schedule deletes this recurring transaction.'
                    : undefined
                }
              />
              <RepeatDateFollower
                date={values.date}
                recurring={values.recurring}
                follow={repeatFollowsDate.current}
                onChange={setRecurring}
              />

              {/* Row 4: extras. */}
              <div className="ledger-chips">
                <TagSelect
                  tag={values.tag}
                  allTags={props.txCache.tags}
                  onChange={(tag) => formik.setFieldValue('tag', tag)}
                />
                <RepeatChip
                  on={values.recurring.enabled}
                  onToggle={() => {
                    if (values.recurring.enabled) {
                      formik.setFieldValue('recurring', {
                        ...values.recurring,
                        enabled: false,
                      });
                      return;
                    }
                    // An existing schedule comes back as it was; anything
                    // else starts monthly on the transaction date's day.
                    repeatFollowsDate.current = !recurringSource;
                    formik.setFieldValue(
                      'recurring',
                      recurringSource
                        ? { ...values.recurring, enabled: true }
                        : {
                            ...recurringDefaultsFor(
                              values.date,
                              values.recurring,
                            ),
                            enabled: true,
                          },
                    );
                  }}
                />
                <button
                  type="button"
                  className={`ledger-chip${memosOpen ? ' is-on' : ''}`}
                  aria-pressed={memosOpen}
                  title={
                    memosOpen
                      ? 'Hide the empty memo fields'
                      : 'Add a memo to the accounts'
                  }
                  onClick={() => {
                    if (memosOpen) {
                      // Hide only: memos that were typed stay.
                      setMemosOpen(false);
                      setMemoShown(
                        new Set(
                          values.lines
                            .filter((l) => l.comment.trim() !== '')
                            .map((l) => l.id),
                        ),
                      );
                      return;
                    }
                    setMemosOpen(true);
                    // Focus the first empty To memo.
                    window.setTimeout(() => {
                      const inputs = Array.from(
                        rootRef.current?.querySelectorAll<HTMLInputElement>(
                          '.ledger-accounts-to .ledger-memo input',
                        ) ?? [],
                      );
                      (
                        inputs.find((i) => i.value === '') ?? inputs[0]
                      )?.focus();
                    }, 0);
                  }}
                >
                  <MemoIcon />
                  <span>Memo</span>
                </button>
                {/* A linked file belongs to one transaction, so it is not
                    offered when editing a schedule directly. */}
                {!recurringEdit && (
                  <LinkSelect
                    app={props.updater.app}
                    value={values.link}
                    onChange={(link) => formik.setFieldValue('link', link)}
                    pickVaultFile={() => props.updater.pickVaultFile()}
                    openLink={(path) => props.updater.openLink(path)}
                    linkExists={(path) => props.updater.linkExists(path)}
                  />
                )}
              </div>

              {showErrors && firstError ? (
                <div className="ledger-form-error" role="alert">
                  {firstError}
                </div>
              ) : null}

              {/* Row 5: buttons. */}
              <div className="ledger-form-actions">
                {deleteButton}
                <span className="ledger-grow" />
                {wide ? (
                  <span className="ledger-form-hint">
                    {`Enter: next field · ${saveShortcut}: save${
                      variant === 'inline' ? ' · Esc: cancel' : ''
                    }`}
                  </span>
                ) : null}
                <button type="button" onClick={props.onCancel}>
                  Cancel
                </button>
                <button
                  ref={submitRef}
                  type="submit"
                  className="mod-cta"
                  disabled={formik.isSubmitting}
                >
                  {props.operation === 'modify' ? 'Save' : 'Add'}
                </button>
              </div>
            </Form>
          );
        }}
      </Formik>
    </div>
  );
};
