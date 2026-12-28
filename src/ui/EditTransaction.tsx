import {
  INITIAL_BALANCES_PAYEE,
  openingBalancesAccount,
} from '../example-ledger';
import { LedgerModifier } from '../file-interface';
import {
  AccountNameContext,
  accountNameError,
  accountPrefixes,
  accountToSave,
  Direction,
  directionOf,
  FILL_FORM_EVENT,
  formatAmountInput,
  FormFill,
  initialBalanceAccountError,
  isInitialBalancesTransaction,
  ledgerIsEmpty,
  LineField,
  LinesBalance,
  linesBalance,
  nextEmptyField,
  normalizeAmountInput,
  openingBalancesFirst,
  otherDirection,
  prefixSuggestions,
  RESET_FORM_EVENT,
  resolveAccount,
  signedAmount,
  subcategoryHint,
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
  dealiasAccount,
  formatComment,
  formatTotal,
  formatTransaction,
  getMemoFromComment,
  getPostingsForPayee,
  getTransactionLink,
  getTransactionTags,
  isRecurringTag,
  MoneyFlow,
  moneyFlow,
  recurringInstanceId,
  recurringTagFor,
  TransactionKind,
} from '../transaction-utils';
import {
  DIRECTION_MEANING,
  DIRECTION_NAME,
  DirectionIcon,
} from './DirectionIcon';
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
import { InfoIcon, TimedNote } from './TimedNote';
import {
  ensureVisible,
  keyboardButtonShown,
  keyboardOpen,
  onVisibleAreaChange,
  revealOnFocus,
  showAboveKeyboard,
} from './viewport';
import { Field, FieldArray, Form, Formik, FormikProps } from 'formik';
import { Platform } from 'obsidian';
import React from 'react';

/*
 * The add/edit transaction form. One page: the date and the payee, the lines
 * (each an account with the amount that leaves it or arrives in it), the
 * total, the extras (tag, repeat, memo, attachment) and the buttons. Styles
 * live in styles.css under `.ledger-form`.
 *
 * A line is outgoing (money leaves its account) or incoming (money arrives
 * in it); its icon says which and switches it. Amounts have no sign, and the
 * one amount left empty balances the others. A new form starts with an
 * outgoing line; switching a line does not move it. The file keeps what was
 * entered: the lines in the form's order, and an amount left empty stays empty,
 * also when the transaction is edited again.
 *
 * Initial balances (the first transaction of an empty ledger, and any
 * transaction with one line on the opening balances account) use the same form
 * with a few parts fixed: that line is the first and cannot be changed (its
 * amount balances the others), every other line needs its amount, and the
 * tag, repeat and attachment are left out.
 */

// The form switches to its two-column layout from this width (its own width,
// not the window's, so it works in a modal, a card or a narrow sidebar).
const WIDE_FORM_WIDTH = 520;

/**
 * Line is analagous to EnhancedExpenseLine, however the types are slightly
 * different to facilitate with use in the form: the amount has no sign, the
 * direction gives it.
 */
interface Line {
  id: number;
  dir: Direction;
  account: string;
  amount: string;
  comment: string;
  reconcile: '' | '*' | '!';
  currency?: string;
}

const emptyLine = (id: number, dir: Direction): Line => ({
  id,
  dir,
  account: '',
  amount: '',
  comment: '',
  reconcile: '',
});

export interface Values {
  payee: string;
  date: string;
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

const LockIcon = (): JSX.Element => (
  <Icon size={13}>
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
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
 * AmountInput is a plain text field for money: it accepts a decimal comma and
 * tidies the value to two decimals when it loses focus (`onCommit` then gets
 * the tidied value instead of `onChange`). While it has the focus and holds
 * an amount, a × clears it, as in the account fields.
 *
 * A minus may be typed to switch a line's direction. The decimal keypad of
 * iPhones and iPads has neither a minus nor an Enter key, so there the field
 * opens the full keyboard, which has both on its 123 page.
 */
const AmountInput: React.FC<{
  value: string;
  onChange: (value: string) => void;
  onCommit?: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  inputRef?: (el: HTMLInputElement | null) => void;
  // Called for Enter (without Ctrl/Cmd) instead of submitting the form.
  onEnter?: () => void;
}> = (props): JSX.Element => {
  const [focused, setFocused] = React.useState(false);
  const input = React.useRef<HTMLInputElement | null>(null);
  const clearable = focused && props.value !== '';
  return (
    <>
      <input
        ref={(el) => {
          input.current = el;
          props.inputRef?.(el);
        }}
        type="text"
        inputMode={Platform.isIosApp ? 'text' : 'decimal'}
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="next"
        autoComplete="off"
        className={`ledger-num${props.className ? ` ${props.className}` : ''}${
          clearable ? ' is-clearable' : ''
        }`}
        value={props.value}
        placeholder={props.placeholder}
        aria-label={props.ariaLabel}
        onChange={(e) => props.onChange(normalizeAmountInput(e.target.value))}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          (props.onCommit ?? props.onChange)(formatAmountInput(props.value));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && props.onEnter) {
            e.preventDefault();
            props.onEnter();
          }
        }}
      />
      {clearable ? (
        <span
          className="ledger-suggest-clear ledger-amount-clear"
          aria-label="Clear"
          role="button"
          // As in TextSuggest: the field keeps the focus, and the clear
          // happens on click so that it works with mouse and touch.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            props.onChange('');
            input.current?.focus();
          }}
        >
          ×
        </span>
      ) : null}
    </>
  );
};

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

/** The note under the lines that says by how much they do not balance. */
const imbalanceText = (
  balance: Extract<LinesBalance, { state: 'unbalanced' }>,
  currency: string,
): string =>
  `${currency}${balance.diff.toFixed(2)} more ${
    balance.more === 'in' ? 'incoming' : 'outgoing'
  }`;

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
  // Focus the payee field (the first account of initial balances) when the
  // form opens.
  autoFocus?: boolean;
}> = (props): JSX.Element => {
  const variant = props.variant ?? 'modal';
  const { accountType } = props.txCache;
  const click = Platform.isMobile ? 'Tap' : 'Click';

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

  // The account initial balances are booked against, e.g. "Equity:Opening
  // Balances".
  const openingBalances = openingBalancesAccount(props.updater.settings);

  // Initial balances: the first transaction of an empty ledger, or one with
  // the opening balances account. Decided once, as the form opens.
  const [initialBalances] = React.useState<boolean>(() =>
    recurringEdit
      ? false
      : props.operation === 'new'
        ? ledgerIsEmpty(props.txCache)
        : isInitialBalancesTransaction(effectiveInitial, openingBalances),
  );
  // The equity line of initial balances, the first line, cannot be changed.
  const isLocked = (index: number): boolean => initialBalances && index === 0;

  const isOpeningLine = (line: Line): boolean =>
    dealiasAccount(line.account, props.txCache.aliases) === openingBalances;
  const fileLines: Line[] = effectiveInitial.value.expenselines
    .filter((line): line is EnhancedExpenseLine => 'account' in line)
    .map((line, i): Line => ({
      id: i,
      dir: directionOf(line.amount),
      account: line.account,
      // An amount the file leaves out stays empty, so that it follows the
      // others. Initial balances need the amount of every account.
      amount:
        line.derived && !initialBalances
          ? ''
          : Math.abs(line.amount).toFixed(2),
      comment: line.comment || '',
      reconcile: line.reconcile,
      currency: line.currency,
    }));
  const initialLines: Line[] = isNew
    ? initialBalances
      ? [
          { ...emptyLine(0, 'out'), account: openingBalances },
          emptyLine(1, 'in'),
        ]
      : [emptyLine(0, 'out'), emptyLine(1, 'in')]
    : initialBalances
      ? openingBalancesFirst(fileLines, isOpeningLine)
      : fileLines;

  // How account names are checked and read (see accountNameError).
  const nameContext: AccountNameContext = {
    existing: new Set(props.txCache.accounts),
    unchanged: new Set(
      initialLines.map((l) => l.account.trim()).filter((a) => a !== ''),
    ),
    aliases: props.txCache.aliases,
    accountType,
    prefixes: accountPrefixes(props.updater.settings),
  };
  // The full name of a typed account, aliases resolved, to find its type.
  const resolve = (account: string): string =>
    resolveAccount(account, nameContext);

  const initialValues: Values = {
    payee: isNew
      ? initialBalances
        ? INITIAL_BALANCES_PAYEE
        : ''
      : effectiveInitial.value.payee,
    date: isNew
      ? window.moment().format('YYYY-MM-DD')
      : window.moment(effectiveInitial.value.date).format('YYYY-MM-DD'),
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

  /* ----- What the lines add up to ----- */

  /**
   * analyse works out what the form's values make: how the lines balance,
   * every line's signed amount (with the empty one filled in, and the equity
   * line of initial balances balancing the rest), the type the accounts make
   * and the total.
   */
  const analyse = (
    values: Values,
  ): {
    balance: LinesBalance;
    amounts: number[];
    flow: MoneyFlow;
    kind: TransactionKind | undefined;
  } => {
    const lines = values.lines;
    const typedAmount = (line: Line): number => {
      const n = parseFloat(line.amount);
      return Number.isNaN(n) ? 0 : signedAmount(line.dir, n);
    };
    // The type and the total are worked out as for the lists (moneyFlow), so
    // the form and the lists always show the same.
    const flowOf = (amounts: number[]): MoneyFlow =>
      moneyFlow(
        lines.map((l, i) => ({
          account: resolve(l.account),
          amount: amounts[i],
        })),
        accountType,
      );
    if (initialBalances) {
      const rest = lines.slice(1).map(typedAmount);
      const own = roundCents(rest.reduce((sum, n) => sum + n, 0));
      const amounts = [roundCents(-own), ...rest];
      const flow = flowOf(amounts);
      return {
        balance: { state: 'balanced' },
        amounts,
        flow,
        kind: flow.kind,
      };
    }
    const balance = linesBalance(lines);
    const fill = balance.state === 'balanced' ? balance.fill : undefined;
    const amounts = lines.map((line, i) =>
      fill?.index === i
        ? signedAmount(line.dir, fill.amount)
        : typedAmount(line),
    );
    const flow = flowOf(amounts);
    // The type is only known once every line has its account and the
    // amounts say where the money goes. A new account without an account
    // prefix has no type yet (it is refused on saving).
    const decided =
      lines.every(
        (l) =>
          l.account.trim() !== '' &&
          accountNameError(l.account, 'out', nameContext) === undefined,
      ) &&
      (balance.state === 'balanced' || balance.state === 'unbalanced');
    return { balance, amounts, flow, kind: decided ? flow.kind : undefined };
  };

  // A brand new transfer may leave the payee empty: it is then named after the
  // accounts ("Checking to Savings"). Existing transactions keep their payee.
  const payeeRequired = (kind: TransactionKind | undefined): boolean =>
    initialBalances || !(isNew && kind === 'transfer');

  /* ----- State ----- */

  // Whether the user typed or picked an account or amount themselves. Until
  // then the lines belong to autofill and follow the payee.
  const accountsTouched = React.useRef(!isNew);
  // The payee the lines were last auto-filled for, so that simply re-focusing
  // the payee field does not clobber anything.
  const lastAutofill = React.useRef<string>('');
  // The line whose icon lights up because a minus switched it, and a counter
  // that replays the highlight.
  const [flip, setFlip] = React.useState<{ id: number; n: number } | null>(
    null,
  );
  // Whether the memo rows are shown under every line (the Memo chip toggles
  // this). Lines that have a memo always show theirs.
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
  // The amount fields of the lines, by line id.
  const lineAmountInputs = React.useRef(new Map<number, HTMLInputElement>());
  const payeeRef = React.useRef<HTMLInputElement | null>(null);
  const submitRef = React.useRef<HTMLButtonElement | null>(null);
  const formikRef = React.useRef<FormikProps<Values>>(null);

  React.useEffect(() => {
    if (focusLineId !== null) {
      lineInputs.current.get(focusLineId)?.focus();
      setFocusLineId(null);
    }
  }, [focusLineId]);

  // The first account field of the initial balances (after the equity line),
  // where typing starts.
  const firstAccountInput = (): HTMLInputElement | undefined =>
    lineInputs.current.get(initialLines[1]?.id ?? -1);

  React.useEffect(() => {
    // New initial balances: a tour card explains the accounts first, and
    // typing starts once it is closed.
    const explained =
      initialBalances &&
      isNew &&
      !!rootRef.current &&
      props.updater.tutorial.explainInitialBalances(rootRef.current, () =>
        firstAccountInput()?.focus(),
      );
    // During the tour the user reads its card first: a focused field would
    // open its suggestions over it.
    if (props.autoFocus && !explained && !props.updater.tutorial.running) {
      // Wait for the modal/card to be laid out before focusing.
      window.setTimeout(
        () =>
          initialBalances
            ? firstAccountInput()?.focus()
            : payeeRef.current?.focus(),
        50,
      );
    }
  }, []);

  /* ----- The tour's example: filled in, or the form reset, on request ----- */

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    // Leaves the field being typed in first (a suggestion field commits its
    // text then), which also closes the on-screen keyboard.
    const afterLeavingField = (
      change: (formik: FormikProps<Values>) => void,
    ): void => {
      (activeDocument.activeElement as HTMLElement | null)?.blur();
      window.setTimeout(() => {
        if (formikRef.current) {
          change(formikRef.current);
        }
      }, 0);
    };
    const onFill = (e: Event): void => {
      const fill = (e as CustomEvent<FormFill>).detail;
      if (!fill || initialBalances) {
        return;
      }
      accountsTouched.current = true;
      lastAutofill.current = '';
      afterLeavingField((formik) => {
        void formik.setValues({
          ...formik.values,
          payee: fill.payee,
          lines: fill.lines.map((l, i) => ({
            ...emptyLine(i, l.dir),
            account: l.account,
            amount: l.amount,
          })),
        });
      });
    };
    const onReset = (): void => {
      afterLeavingField((formik) => {
        // The lines are left to autofill again, as in a new form.
        accountsTouched.current = !isNew;
        lastAutofill.current = '';
        repeatFollowsDate.current = false;
        setMemosOpen(false);
        setMemoShown(
          new Set(
            initialLines.filter((l) => l.comment !== '').map((l) => l.id),
          ),
        );
        setScheduleEdits(0);
        setFlip(null);
        formik.resetForm();
      });
    };
    root.addEventListener(FILL_FORM_EVENT, onFill);
    root.addEventListener(RESET_FORM_EVENT, onReset);
    return () => {
      root.removeEventListener(FILL_FORM_EVENT, onFill);
      root.removeEventListener(RESET_FORM_EVENT, onReset);
    };
  }, []);

  /* ----- Layout: roomier when the form itself is wide enough ----- */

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
    return revealOnFocus(root, reveal);
  }, []);

  // Whether the buttons make room for the "x" that Obsidian's iPhone app shows
  // above the keyboard.
  const [besideKeyboardButton, setBesideKeyboardButton] =
    React.useState(keyboardButtonShown);
  React.useEffect(() => {
    const update = (): void => setBesideKeyboardButton(keyboardButtonShown());
    update();
    return onVisibleAreaChange(update);
  }, []);

  /* ----- Autofill ----- */

  /**
   * autofillAccounts fills the lines from the most recent transaction with
   * the same payee: its accounts in their order, outgoing or incoming as they
   * were, without amounts. Only for new transactions, and only as long as the user has not
   * changed the lines themselves. With no match, lines that came from an
   * earlier autofill are cleared again.
   */
  const autofillAccounts = (
    formik: FormikProps<Values>,
    payee: string,
  ): void => {
    if (initialBalances || !isNew || accountsTouched.current || payee === '') {
      return;
    }
    if (payee === lastAutofill.current) {
      return;
    }
    const hadAutofill = lastAutofill.current !== '';
    lastAutofill.current = payee;

    const postings = getPostingsForPayee(props.txCache.transactions, payee);
    if (postings.length === 0) {
      if (hadAutofill) {
        formik.setFieldValue('lines', [
          emptyLine(0, 'out'),
          emptyLine(1, 'in'),
        ]);
      }
      return;
    }
    const lines = postings.map((p, i): Line => ({
      ...emptyLine(i, directionOf(p.amount)),
      account: p.account,
    }));
    // Always keep at least two lines.
    formik.setFieldValue(
      'lines',
      lines.length >= 2
        ? lines
        : [...lines, emptyLine(lines.length, otherDirection(lines[0].dir))],
    );
  };

  /* ----- Suggestions ----- */

  // Every account field offers the same list, with the account prefixes
  // themselves, so there is something to pick before the ledger has
  // accounts. The opening balances account is left out: only the initial
  // balances use it, and there its line is fixed.
  const prefixes = nameContext.prefixes;
  const allAccounts = union(
    props.txCache.accounts.filter((a) => a !== openingBalances),
    prefixSuggestions(prefixes, [
      'asset',
      'liability',
      'income',
      'expense',
      'equity',
    ]),
  );
  // Initial balances are only entered for asset and liability accounts.
  const assetsAndLiabilities = union(
    props.txCache.assetAccounts,
    props.txCache.liabilityAccounts,
    prefixSuggestions(prefixes, ['asset', 'liability']),
  );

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

  /** addLine adds an incoming line at the end and focuses it. */
  const addLine = (formik: FormikProps<Values>): void => {
    const lines = formik.values.lines;
    const id = lines.reduce((max, line) => Math.max(max, line.id), -1) + 1;
    formik.setFieldValue('lines', [...lines, emptyLine(id, 'in')]);
    setFocusLineId(id);
  };

  return (
    <div
      ref={rootRef}
      className={`ledger-form ledger-form-${variant}${wide ? ' is-wide' : ''}`}
    >
      {variant === 'modal' ? (
        <h3 className="ledger-form-title">
          {recurringEdit
            ? 'Edit recurring transaction'
            : initialBalances
              ? props.operation === 'modify'
                ? 'Edit initial balances'
                : 'Add initial balances'
              : props.operation === 'modify'
                ? 'Edit transaction'
                : 'Add to ledger'}
        </h3>
      ) : null}

      <Formik
        innerRef={formikRef}
        initialValues={initialValues}
        validateOnChange={true}
        validateOnBlur={false}
        validate={(values) => {
          const errors: ValueErrors = {};
          const { balance, kind } = analyse(values);

          if (values.date === '') {
            errors.date = 'Choose a date.';
          }
          if (payeeRequired(kind) && values.payee.trim() === '') {
            errors.payee = initialBalances
              ? 'Enter a payee.'
              : 'Enter who the payment was to or from.';
          }
          // A new account must follow the account prefixes; initial balances
          // only go to asset and liability accounts. The fixed equity line of
          // initial balances is not checked.
          const editable = values.lines.filter((_line, i) => !isLocked(i));
          const nameError = editable
            .map(
              (line) =>
                accountNameError(
                  line.account,
                  initialBalances ? 'initial-balances' : line.dir,
                  nameContext,
                ) ??
                (initialBalances
                  ? initialBalanceAccountError(line.account, nameContext)
                  : undefined),
            )
            .find((e) => e !== undefined);
          if (editable.some((line) => line.account.trim() === '')) {
            errors.lines = 'Choose an account for every line.';
          } else if (nameError) {
            errors.lines = nameError;
          } else if (initialBalances) {
            if (editable.some((l) => !isAmount(l.amount))) {
              errors.lines = 'Enter the balance of every account.';
            }
          } else if (balance.state === 'invalid') {
            errors.lines = 'Check the amounts.';
          } else if (balance.state === 'open') {
            errors.lines = values.lines.every((l) => l.amount.trim() === '')
              ? 'Enter the amount.'
              : 'Leave at most one amount empty.';
          } else if (balance.state === 'unbalanced') {
            errors.lines = `The lines do not balance: ${imbalanceText(
              balance,
              props.currencySymbol,
            )}.`;
          }
          return errors;
        }}
        onSubmit={async (submitted) => {
          const { balance, amounts, kind } = analyse(submitted);
          // The line whose amount was left empty, if any. For initial balances
          // it is the equity line, which cannot be typed.
          const derivedIndex = initialBalances
            ? 0
            : balance.state === 'balanced'
              ? balance.fill?.index
              : undefined;
          // Work on a copy. New accounts get their prefix's capitals
          // (accountToSave).
          const values: Values = {
            ...submitted,
            lines: submitted.lines.map((l, i) => ({
              ...l,
              account: isLocked(i)
                ? l.account
                : accountToSave(l.account, nameContext),
            })),
          };
          // Every line with its signed amount, in the form's order.
          const withAmounts = values.lines.map((line, i) => ({
            line,
            amount: amounts[i],
          }));
          const expenselines: EnhancedExpenseLine[] = withAmounts.map(
            ({ line, amount }, i) => ({
              account: line.account,
              dealiasedAccount: line.account,
              amount,
              derived: i === derivedIndex ? true : undefined,
              reconcile: line.reconcile,
              comment: line.comment.trim() || undefined,
              currency: line.currency,
            }),
          );

          let localPayee = values.payee.trim();
          if (kind === 'transfer' && localPayee === '') {
            const names = (outgoing: boolean): string =>
              withAmounts
                .filter((l) => l.amount < 0 === outgoing)
                .map((l) => l.line.account.split(':').last())
                .join(' and ');
            localPayee = `${names(true)} to ${names(false)}`;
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
            void props.updater
              .createRecurring(rt, values.date, link)
              .then(done);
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
              void props.updater.appendLedger(txStr).then(() => {
                done();
                // The tutorial's last card follows saved initial balances.
                if (initialBalances && isNew) {
                  props.updater.tutorial.initialBalancesSaved();
                }
              });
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
          const { balance, amounts, flow, kind } = analyse(values);
          const fill = balance.state === 'balanced' ? balance.fill : undefined;
          const showErrors = formik.submitCount > 0;
          const errors = formik.errors as ValueErrors;
          const firstError = errors.payee || errors.lines || errors.date;
          const currency =
            lines.find((l) => l.currency)?.currency ?? props.currencySymbol;

          // An account that is only an account prefix (e.g. "Expenses") may
          // be meant to have a subcategory. Shown once the field was left
          // (suggestion fields commit then), unless a transaction already
          // uses the account.
          const subcategoryNote = lines
            .map((l) => resolve(l.account))
            .filter((a) => !props.txCache.accountUsage.has(a))
            .map((a) => subcategoryHint(a, prefixes))
            .find((note) => note !== undefined);

          // Lines can be removed down to two (initial balances: the equity
          // line and one account).
          const removable = lines.length > 2;

          /*
           * Enter moves on once the field holds a valid value: the payee,
           * then each line's account and amount, then the Add/Save button.
           * An amount the form fills in itself is skipped. With an invalid
           * value it stays put.
           */
          // Enter moves on to the next empty field (see nextEmptyField), or
          // to Add. It looks at the lines once the form has re-rendered: a
          // payee may just have filled them in.
          const focusNextEmpty = (from: LineField | null): void => {
            focusSoon(() => {
              const current = formikRef.current?.values.lines ?? [];
              const next = nextEmptyField(current, from, {
                fixed: isLocked,
                amountsRequired: initialBalances,
              });
              if (!next) {
                return submitRef.current;
              }
              const id = current[next.line].id;
              return next.field === 'account'
                ? lineInputs.current.get(id)
                : lineAmountInputs.current.get(id);
            });
          };

          const touch = (): void => {
            accountsTouched.current = true;
          };

          const accountField = (index: number): JSX.Element => {
            const line = lines[index];
            return (
              <Field
                name={`lines.${index}.account`}
                component={TextSuggest}
                className="ledger-grow"
                placeholder={
                  initialBalances
                    ? 'Account'
                    : line.dir === 'out'
                      ? 'Outgoing account'
                      : 'Incoming account'
                }
                ariaLabel={`${DIRECTION_NAME[line.dir]} account`}
                suggestions={
                  initialBalances ? assetsAndLiabilities : allAccounts
                }
                usage={props.txCache.accountUsage}
                newValueLabel="New account"
                preferExisting
                inputRef={(el: HTMLInputElement | null) => {
                  if (el) {
                    lineInputs.current.set(line.id, el);
                  } else {
                    lineInputs.current.delete(line.id);
                  }
                }}
                onEnter={(value: string) => {
                  if (value.trim() !== '') {
                    focusNextEmpty({ line: index, field: 'account' });
                  }
                }}
                onSelectValue={(value: string) => {
                  if (value !== line.account) {
                    touch();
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

          /** The fixed equity line of initial balances: it balances the rest. */
          const lockedRow = (index: number): JSX.Element => {
            const line = lines[index];
            const dir = directionOf(amounts[index]);
            return (
              <div
                className="ledger-line-row is-locked"
                data-dir={dir}
                aria-label={`${line.account}, fixed`}
                title="Initial balances are always booked against this account"
              >
                <span className="ledger-dir">
                  <DirectionIcon dir={dir} />
                </span>
                <span className="ledger-locked-value ledger-grow">
                  {line.account}
                </span>
                <span className="ledger-locked-value ledger-num">
                  {Math.abs(amounts[index]).toFixed(2)}
                </span>
                <span className="ledger-lock-icon" aria-hidden="true">
                  <LockIcon />
                </span>
              </div>
            );
          };

          const lineRow = (index: number, remove: () => void): JSX.Element => {
            const line = lines[index];
            const other = otherDirection(line.dir);
            return (
              <div className="ledger-line-row" data-dir={line.dir}>
                <button
                  type="button"
                  className={`ledger-dir${
                    flip?.id === line.id ? ` is-switched-${flip.n % 2}` : ''
                  }`}
                  aria-label={`${DIRECTION_NAME[line.dir]}: ${
                    DIRECTION_MEANING[line.dir]
                  }. ${click} to make it ${DIRECTION_NAME[other].toLowerCase()}.`}
                  onClick={() => {
                    touch();
                    formik.setFieldValue(`lines.${index}.dir`, other);
                  }}
                >
                  <DirectionIcon dir={line.dir} />
                </button>
                <div className="ledger-field ledger-line">
                  {accountField(index)}
                </div>
                <div className="ledger-field ledger-line-amount">
                  <AmountInput
                    ariaLabel={`Amount for ${line.account || 'this account'}`}
                    placeholder={
                      fill?.index === index
                        ? fill.amount.toFixed(2)
                        : initialBalances
                          ? '0.00'
                          : ''
                    }
                    value={line.amount}
                    onChange={(v) => {
                      touch();
                      formik.setFieldValue(`lines.${index}.amount`, v);
                    }}
                    // A minus switches the line's direction; amounts never
                    // keep a sign.
                    onCommit={(v) => {
                      if (v.startsWith('-')) {
                        formik.setFieldValue(`lines.${index}`, {
                          ...line,
                          amount: v.slice(1),
                          dir: other,
                        });
                        setFlip((f) => ({ id: line.id, n: (f?.n ?? 0) + 1 }));
                      } else if (v !== line.amount) {
                        formik.setFieldValue(`lines.${index}.amount`, v);
                      }
                    }}
                    inputRef={(el) => {
                      if (el) {
                        lineAmountInputs.current.set(line.id, el);
                      } else {
                        lineAmountInputs.current.delete(line.id);
                      }
                    }}
                    // Left empty, the line may balance the others. Initial
                    // balances need an amount on every line.
                    onEnter={() => {
                      if (
                        isAmount(line.amount) ||
                        (line.amount.trim() === '' && !initialBalances)
                      ) {
                        focusNextEmpty({ line: index, field: 'amount' });
                      }
                    }}
                  />
                </div>
                {removable ? (
                  <button
                    type="button"
                    className="ledger-line-remove"
                    aria-label={`Remove ${line.account || 'this line'}`}
                    title="Remove this line"
                    onClick={() => {
                      touch();
                      remove();
                    }}
                  >
                    <CloseIcon />
                  </button>
                ) : (
                  // The last two lines cannot be removed.
                  <span aria-hidden="true" />
                )}
              </div>
            );
          };

          const hasError = (key: keyof ValueErrors): string =>
            showErrors && errors[key] ? ' has-error' : '';

          return (
            <Form
              className={`ledger-form-grid${
                initialBalances ? ' is-initial-balances' : ''
              }`}
              onKeyDown={(e) => {
                // Ctrl/Cmd+Enter saves from any field. Leaving the field first
                // commits what is typed into a suggest field; the save then
                // waits for that to reach the form's values. The focus goes to
                // the card, if there is one, so that its keys still work when
                // the form stays open with an error.
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  if (e.repeat || formik.isSubmitting) {
                    return;
                  }
                  (activeDocument.activeElement as HTMLElement | null)?.blur();
                  e.currentTarget
                    .closest<HTMLElement>('.ledger-card-form')
                    ?.focus({ preventScroll: true });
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

              {/* Row 1: date and payee, the "title" of the transaction. */}
              <div className="ledger-form-row ledger-form-top">
                <div className={`ledger-field ledger-date${hasError('date')}`}>
                  <Field type="date" name="date" aria-label="Date" />
                </div>
                <div
                  className={`ledger-field ledger-payee ledger-grow${hasError('payee')}`}
                >
                  <span className="ledger-payee-icon" aria-hidden="true">
                    <StoreIcon />
                  </span>
                  <Field
                    name="payee"
                    component={TextSuggest}
                    className="ledger-grow"
                    placeholder={
                      payeeRequired(kind)
                        ? 'Payee'
                        : 'Payee (optional for transfers)'
                    }
                    ariaLabel="Payee"
                    preferAbove={inSheet}
                    suggestions={props.txCache.payees}
                    usage={props.txCache.payeeUsage}
                    newValueLabel="New payee"
                    onSelectValue={(payee: string) =>
                      autofillAccounts(formik, payee.trim())
                    }
                    inputRef={(el: HTMLInputElement | null) => {
                      payeeRef.current = el;
                    }}
                    onEnter={(payee: string) => {
                      if (payee.trim() !== '' || !payeeRequired(kind)) {
                        focusNextEmpty(null);
                      }
                    }}
                  />
                </div>
              </div>

              {/* Row 2: the lines, outgoing and incoming. */}
              <FieldArray name="lines">
                {(arrayHelpers) => (
                  <div className={`ledger-accounts${hasError('lines')}`}>
                    {lines.map((line, i) => (
                      <div className="ledger-line-group" key={line.id}>
                        {isLocked(i)
                          ? lockedRow(i)
                          : lineRow(i, () => arrayHelpers.remove(i))}
                        {showMemo(line) ? memoRow(i) : null}
                      </div>
                    ))}
                    <div className="ledger-addrow">
                      <button
                        type="button"
                        className="ledger-link-btn"
                        onClick={() => addLine(formik)}
                      >
                        <PlusIcon />
                        Add account
                      </button>
                      {balance.state === 'unbalanced' ? (
                        <span className="ledger-balance is-unbalanced">
                          {imbalanceText(balance, currency)}
                        </span>
                      ) : balance.state === 'balanced' &&
                        !initialBalances &&
                        lines.length > 2 ? (
                        <span className="ledger-balance is-balanced">
                          balanced ✓
                        </span>
                      ) : null}
                    </div>
                  </div>
                )}
              </FieldArray>

              {/* Row 3: the total, written as the lists write it (see
                  moneyFlow). Initial balances total what the accounts hold
                  together. Without a type yet it has no sign. */}
              <div
                className={`ledger-total-row ledger-kind-${
                  initialBalances ? 'none' : (kind ?? 'none')
                }`}
                aria-live="polite"
              >
                <span className="ledger-total-label">Total</span>
                <span className="ledger-total-value">
                  {formatTotal(
                    kind
                      ? flow
                      : { kind: 'transfer', total: Math.abs(flow.total) },
                    currency,
                  )}
                </span>
              </div>

              {subcategoryNote ? (
                <div className="ledger-form-note" role="status">
                  <InfoIcon />
                  <span>{subcategoryNote}</span>
                </div>
              ) : null}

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
                {initialBalances ? null : (
                  <TagSelect
                    tag={values.tag}
                    allTags={props.txCache.tags}
                    onChange={(tag) => formik.setFieldValue('tag', tag)}
                  />
                )}
                {initialBalances ? null : (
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
                )}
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
                    // Focus the first empty memo.
                    window.setTimeout(() => {
                      const inputs = Array.from(
                        rootRef.current?.querySelectorAll<HTMLInputElement>(
                          '.ledger-accounts .ledger-memo input',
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
                    offered when editing a schedule directly. Initial
                    balances have no receipt. */}
                {!recurringEdit && !initialBalances && (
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
              <div
                className={`ledger-form-actions${
                  besideKeyboardButton ? ' is-beside-keyboard-button' : ''
                }`}
              >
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
