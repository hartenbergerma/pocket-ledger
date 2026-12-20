import { LedgerModifier } from '../file-interface';
import type { EnhancedExpenseLine, TransactionCache } from '../parser';
import {
  averageMonthlyRecurringTotals,
  effectiveDueDate,
  isDue,
  materializeTransaction,
  RecurringTransaction,
} from '../recurring';
import { ISettings } from '../settings';
import {
  getTotal,
  getTransactionKind,
  matchesSearch,
  parseSearchQuery,
  searchableRecurring,
} from '../transaction-utils';
import {
  CARD_GAP,
  cardEditProps,
  CardFormTitle,
  CardLayout,
  CardLayoutChoice,
  CardLayoutChooser,
  cardListProps,
  cardListStyles,
  compactChoice,
  fromToLabels,
  kindLabel,
  useCardLayout,
} from './CardList';
import { InlineForm, useInlineEditor } from './InlineEditor';
import { RecurringIcon, summarizeRecurrence } from './Recurring';
import React from 'react';
import styled from 'styled-components';

const summarize = (rt: RecurringTransaction): string =>
  summarizeRecurrence({
    enabled: true,
    intervalCount: rt.intervalCount,
    unit: rt.unit,
    weekday: rt.weekday ?? 1,
    dayOfMonth: rt.dayOfMonth ?? 1,
    adjustToWorkday: rt.adjustToWorkday,
  });

/**
 * accountsFor returns the from/to account summary for a recurring transaction,
 * matching the convention used in the transaction list (last line is "from").
 */
const accountsFor = (
  rt: RecurringTransaction,
  segments: number,
): { from: string; to: string } => {
  const accountLines = rt.expenselines.filter(
    (line): line is EnhancedExpenseLine => 'account' in line,
  );
  return fromToLabels(accountLines, segments);
};

const RecurringStyles = styled.div`
  ${cardListStyles}
  margin-top: 24px;

  .is-mobile & {
    margin-top: 16px;
  }

  .ledger-recurring-heading {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .ledger-recurring-heading .ledger-recurring-icon {
    stroke: var(--text-muted);
  }

  .ledger-recurring-due {
    color: var(--text-on-accent);
    background: var(--interactive-accent);
    border-radius: 8px;
    padding: 0 7px;
    font-size: 0.85em;
    font-style: normal;
  }

  .ledger-recurring-average {
    margin: 0 0 10px;
    color: var(--text-muted);
    font-size: 0.85em;
  }

  /* Wide: "from ➜ to" takes the remaining room between schedule and amount;
     the schedule column is as wide as the longest schedule. */
  &.ledger-card-layout-wide .ledger-card-row > .ledger-recurring-schedule {
    width: var(--ledger-card-schedule-w, auto);
  }

  /* The schedule matters most for a recurring transaction, so it reads a
     little stronger than the muted "from ➜ to", in every layout. That
     difference in style also separates the two where they share a line. */
  .ledger-recurring-schedule,
  .ledger-recurring-details-schedule {
    color: var(--text-normal);
    font-weight: 500;
  }

  .ledger-schedule-label {
    display: inline-flex;
    align-items: center;
    gap: 0.3em;
  }

  /* Sized in em so the arrows match the schedule text. */
  .ledger-schedule-label .ledger-recurring-icon {
    flex-shrink: 0;
    width: 1em;
    height: 1em;
    margin: 0;
    fill: none;
    stroke: currentColor;
  }

  /* Medium: the schedule part of the details line is as wide as the longest
     schedule, so "from ➜ to" after it lines up across cards. */
  &.ledger-card-layout-medium .ledger-recurring-details-schedule {
    flex-shrink: 0;
    width: var(--ledger-card-schedule-w, auto);
    margin-right: ${CARD_GAP}px;
  }

  &.ledger-card-layout-wide .ledger-card-row > .ledger-card-accounts {
    flex: 1 1 auto;
    min-width: 0;
  }

  .ledger-recurring-accept {
    margin: 0;
    white-space: nowrap;
  }

  /* Highlight the Add/Skip button when the schedule is due. */
  .ledger-recurring-accept.is-due {
    box-shadow: 0 0 0 2px var(--interactive-accent);
  }

  /* On mobile the Add/Skip button is a larger, rounded touch target. When due
     it gets an accent border, matching the "Due" pill. */
  .is-mobile & .ledger-recurring-accept {
    height: 40px;
    padding: 0 16px;
    border-radius: 20px;
    background: var(--background-secondary);
    border: 1px solid transparent;
    box-shadow: none;
  }

  /* Hover only where there is a real pointer: on touch screens :hover
     sticks to the last tapped element. */
  @media (hover: hover) {
    .is-mobile & .ledger-recurring-accept:hover {
      background: var(--background-modifier-hover);
    }
  }

  .is-mobile & .ledger-recurring-accept.is-due {
    border-color: var(--interactive-accent);
  }
`;

/**
 * chooseRecurringLayout returns the roomiest layout in which the recurring
 * columns (next date, payee, schedule, "from ➜ to", amount) stay aligned
 * across all cards.
 */
// Generous upper bound (px) of the space between the schedule and "from ➜ to"
// on the medium layout's details line: its margin plus the 0.3em column gap.
const DETAILS_SEPARATOR = CARD_GAP + 6;

const chooseRecurringLayout: CardLayoutChooser = (
  w,
  fits,
): CardLayoutChoice => {
  const {
    date = 0,
    payee = 0,
    schedule = 0,
    accounts = 0,
    total = 0,
    actions = 0,
  } = w;
  if (
    fits(date + payee + schedule + accounts + total + actions + 5 * CARD_GAP)
  ) {
    return { layout: 'wide', widths: { date, payee, schedule, total } };
  }
  // Medium: the left block is as wide as the longer of its two lines. The
  // details line is the widest schedule (every card's schedule part gets that
  // width), the space after it and the widest "from ➜ to".
  const details = schedule + DETAILS_SEPARATOR + accounts;
  const left = Math.max(date + CARD_GAP + payee, details);
  if (fits(left + total + actions + 2 * CARD_GAP)) {
    return { layout: 'medium', widths: { date, schedule, total } };
  }
  // Tall: like medium, with the schedule and "from ➜ to" on separate lines.
  const tallLeft = Math.max(date + CARD_GAP + payee, schedule, accounts);
  if (fits(tallLeft + total + actions + 2 * CARD_GAP)) {
    return { layout: 'tall', widths: { date, total } };
  }
  // Compact: everything stacked on the left, the amount with Add/Skip below it
  // on the right.
  return compactChoice(w, fits, Math.max(total, actions));
};

interface RecurringRow {
  rt: RecurringTransaction;
  dueDate: string;
  due: boolean;
  total: string;
  kindClass: string;
  kindTitle: string;
  from: string;
  to: string;
  summary: string;
}

/**
 * RecurringAverage renders a short summary of the average monthly recurring
 * expenses and income, e.g. "Ø $1500/month expenses · $3000/month income".
 * Expenses and income are classified by account type (see
 * TransactionCache.accountType). Renders nothing when both averages round to
 * zero.
 */
const RecurringAverage: React.FC<{
  txCache: TransactionCache;
  settings: ISettings;
}> = ({ txCache, settings }): JSX.Element | null => {
  const totals = React.useMemo(
    () =>
      averageMonthlyRecurringTotals(
        txCache.recurringTransactions,
        txCache.accountType,
      ),
    [txCache.recurringTransactions, txCache.accountType],
  );

  const expenses = Math.round(totals.expenses);
  const income = Math.round(totals.income);
  const format = (value: number): string =>
    `${settings.currencySymbol}${value.toLocaleString()}`;

  const parts: string[] = [];
  if (income !== 0) {
    parts.push(`+ ${format(income)}`);
  }
  if (expenses !== 0) {
    parts.push(`- ${format(expenses)}`);
  }
  if (parts.length === 0) {
    return null;
  }

  return (
    <p className="ledger-recurring-average">
      Ø monthly recurring income/expenses: {parts.join(' / ')}
    </p>
  );
};

const useRecurringRows = (
  txCache: TransactionCache,
  settings: ISettings,
): RecurringRow[] =>
  React.useMemo(() => {
    const today = window.moment().format('YYYY-MM-DD');
    const country = settings.holidayCountry;
    return txCache.recurringTransactions
      .map((rt): RecurringRow => {
        const { from, to } = accountsFor(rt, settings.accountNameSegments);
        const dueDate = effectiveDueDate(rt, country);
        const tx = materializeTransaction(rt, dueDate);
        const kind = getTransactionKind(tx, txCache.accountType);
        return {
          rt,
          dueDate,
          due: isDue(rt, today, country),
          total: getTotal(tx, settings.currencySymbol, txCache.accountType),
          kindClass: `ledger-kind-${kind}`,
          kindTitle: kindLabel(kind),
          from,
          to,
          summary: summarize(rt),
        };
      })
      .sort((a, b) =>
        a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0,
      );
  }, [
    txCache.recurringTransactions,
    settings.holidayCountry,
    settings.currencySymbol,
    txCache.accountType,
    settings.accountNameSegments,
  ]);

/**
 * RecurringActions renders the Add/Skip button for a recurring transaction.
 * Editing happens by clicking the card itself; deleting from the edit form.
 */
const RecurringActions: React.FC<{
  row: RecurringRow;
  updater: LedgerModifier;
}> = ({ row, updater }): JSX.Element => (
  <span className="ledger-card-actions">
    <button
      className={
        row.due ? 'ledger-recurring-accept is-due' : 'ledger-recurring-accept'
      }
      onClick={() => updater.promptAcceptRecurring(row.rt)}
    >
      Add/Skip
    </button>
  </span>
);

/**
 * ScheduleLabel is the schedule summary led by the recurring arrows, drawn
 * plainly (no pill) at the size of the surrounding text.
 */
const ScheduleLabel: React.FC<{ summary: string }> = ({
  summary,
}): JSX.Element => (
  <span className="ledger-schedule-label">
    <RecurringIcon padding={1} />
    {summary}
  </span>
);

interface RecurringParts {
  date: JSX.Element;
  payee: JSX.Element;
  schedule: JSX.Element;
  accounts: (inline: boolean) => JSX.Element;
  details: JSX.Element;
  total: JSX.Element;
}

/**
 * recurringParts builds the individual pieces of a recurring card, so the same
 * markup is used both for the visible card (in any layout) and for the hidden
 * measuring copy.
 */
const recurringParts = (row: RecurringRow): RecurringParts => ({
  date: (
    <span className="ledger-card-date" data-measure="date">
      {row.dueDate}
      {row.due ? <span className="ledger-recurring-due">Due</span> : null}
    </span>
  ),
  payee: (
    <span className="ledger-card-payee" data-measure="payee">
      <span className="ledger-card-payee-name">{row.rt.payee}</span>
    </span>
  ),
  schedule: (
    <span
      className="ledger-card-text ledger-recurring-schedule"
      data-measure="schedule"
    >
      <ScheduleLabel summary={row.summary} />
    </span>
  ),
  accounts: (inline: boolean) => (
    <span
      className={`ledger-card-text ledger-card-accounts${
        inline ? ' is-inline' : ''
      }`}
      data-measure="accounts"
    >
      <span>{row.from} ➜</span>
      <span>{row.to}</span>
    </span>
  ),
  // Medium: the schedule and the accounts share the line below the payee.
  details: (
    <span className="ledger-card-text ledger-card-accounts is-inline">
      <span className="ledger-recurring-details-schedule">
        <ScheduleLabel summary={row.summary} />
      </span>
      <span>{row.from} ➜</span>
      <span>{row.to}</span>
    </span>
  ),
  total: (
    <span className="ledger-card-total" data-measure="total">
      {row.total}
    </span>
  ),
});

const RecurringEntry: React.FC<{
  row: RecurringRow;
  layout: CardLayout;
  updater: LedgerModifier;
  txCache: TransactionCache;
  settings: ISettings;
}> = ({ row, layout, updater, txCache, settings }): JSX.Element => {
  const editor = useInlineEditor();
  const key = `rt:${row.rt.id}`;

  // The schedule being edited shows a title row (clicking it closes the form)
  // with the form below.
  if (editor && editor.openKey === key) {
    return (
      <div className="ledger-card is-editing">
        <CardFormTitle
          title="Edit recurring transaction"
          onClose={() => editor.request(null)}
        />
        <InlineForm
          editor={editor}
          updater={updater}
          txCache={txCache}
          settings={settings}
          operation="modify"
          recurring={row.rt}
        />
      </div>
    );
  }

  const parts = recurringParts(row);
  const actions = <RecurringActions row={row} updater={updater} />;

  let body: JSX.Element;
  if (layout === 'wide') {
    body = (
      <div className="ledger-card-row">
        {parts.date}
        {parts.payee}
        {parts.schedule}
        {parts.accounts(true)}
        {parts.total}
        {actions}
      </div>
    );
  } else if (layout === 'medium') {
    body = (
      <div className="ledger-card-row">
        <div className="ledger-card-left">
          <div className="ledger-card-top">
            {parts.date}
            {parts.payee}
          </div>
          {parts.details}
        </div>
        {parts.total}
        {actions}
      </div>
    );
  } else if (layout === 'tall') {
    body = (
      <div className="ledger-card-row">
        <div className="ledger-card-left">
          <div className="ledger-card-top">
            {parts.date}
            {parts.payee}
          </div>
          {parts.schedule}
          {parts.accounts(true)}
        </div>
        {parts.total}
        {actions}
      </div>
    );
  } else {
    body = (
      <div className="ledger-card-row">
        <div className="ledger-card-left">
          <div className="ledger-card-top">
            {parts.date}
            {parts.payee}
          </div>
          {parts.schedule}
          {parts.accounts(false)}
        </div>
        <div className="ledger-card-side">
          {parts.total}
          {actions}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`ledger-card ${row.kindClass}`}
      title={row.kindTitle}
      aria-label={`Edit recurring ${row.rt.payee}`}
      {...cardEditProps(() =>
        editor ? editor.request(key) : updater.openRecurringEditModal(row.rt),
      )}
    >
      {body}
    </div>
  );
};

/**
 * RecurringList renders the recurring transactions below the transaction list,
 * sorted by their next evaluation date, as cards that adapt to the available
 * width (see CardList). Due transactions can be added to the ledger with one
 * click; clicking a card opens it for editing (with a Delete button).
 */
export const RecurringList: React.FC<{
  txCache: TransactionCache;
  updater: LedgerModifier;
  settings: ISettings;
  // How many schedules to show before "Show all".
  pageSize?: number;
  // The dashboard's search; only matching schedules are shown.
  search?: string;
}> = (props): JSX.Element | null => {
  const allRows = useRecurringRows(props.txCache, props.settings);
  const searching = (props.search ?? '').trim() !== '';
  const rows = React.useMemo(() => {
    if (!searching) {
      return allRows;
    }
    const query = parseSearchQuery(props.search ?? '');
    return allRows.filter((row) =>
      matchesSearch(searchableRecurring(row.rt), query),
    );
  }, [allRows, props.search, searching]);
  // Only the next few upcoming schedules are shown by default; "Show all"
  // expands the rest. The rows are sorted by due date, so the slice keeps the
  // soonest ones.
  const [visibleCount, setVisibleCount] = React.useState(props.pageSize ?? 10);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const measureRef = React.useRef<HTMLDivElement>(null);

  // While searching, every match is shown so none hides behind "Show all".
  const visible = React.useMemo(
    () => (searching ? rows : rows.slice(0, visibleCount)),
    [rows, visibleCount, searching],
  );
  const choice = useCardLayout(
    rootRef,
    measureRef,
    visible,
    chooseRecurringLayout,
  );

  if (rows.length === 0) {
    return null;
  }

  return (
    <RecurringStyles ref={rootRef} {...cardListProps(choice)}>
      <h2 className="ledger-recurring-heading">
        <RecurringIcon size={18} /> Recurring
      </h2>
      <RecurringAverage txCache={props.txCache} settings={props.settings} />
      {visible.map((row) => (
        <RecurringEntry
          key={row.rt.id}
          row={row}
          layout={choice.layout}
          updater={props.updater}
          txCache={props.txCache}
          settings={props.settings}
        />
      ))}
      {rows.length > visible.length ? (
        <button
          className="ledger-card-more"
          onClick={() => setVisibleCount(rows.length)}
        >
          Show all
        </button>
      ) : null}
      <div className="ledger-card-measure" ref={measureRef} aria-hidden="true">
        {visible.map((row) => {
          const parts = recurringParts(row);
          return (
            <div key={row.rt.id} className={row.kindClass}>
              {parts.date}
              {parts.payee}
              {parts.schedule}
              {parts.accounts(true)}
              {parts.details}
              {parts.total}
            </div>
          );
        })}
        {visible.length > 0 ? (
          <span data-measure="actions">
            <RecurringActions row={visible[0]} updater={props.updater} />
          </span>
        ) : null}
      </div>
    </RecurringStyles>
  );
};
